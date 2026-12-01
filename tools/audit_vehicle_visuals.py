"""Read-only audit of vehicle detail and lossless compression against Git history."""
import argparse
from collections import Counter
import hashlib
import io
import json
from pathlib import Path
import subprocess

from PIL import Image, ImageDraw, ImageOps
from optimize_glb import read_glb

ROOT = Path(__file__).resolve().parents[1]


def git(*args):
    return subprocess.run(['git', *args], cwd=ROOT, check=True, capture_output=True).stdout


def payload(doc, binary, index):
    view = doc['bufferViews'][index]
    start = view.get('byteOffset', 0)
    return binary[start:start + view['byteLength']]


def images(doc, binary):
    result = []
    for image in doc.get('images', []):
        with Image.open(io.BytesIO(payload(doc, binary, image['bufferView']))) as decoded:
            rgba = decoded.convert('RGBA')
            result.append((rgba.size, hashlib.sha256(rgba.tobytes()).hexdigest()))
    return result


def source(doc, texture_index):
    texture = doc['textures'][texture_index]
    return texture.get('source', texture.get('extensions', {}).get('EXT_texture_webp', {}).get('source'))


def audit(baseline):
    manifest = json.loads((ROOT / 'web/public/assets/vehicles/manifest.json').read_text(encoding='utf-8'))
    rows, tiles = [], []
    for vehicle in manifest['vehicles']:
        entry = dict(number=vehicle['index'] + 1, name=vehicle['name'],
                     ai_body_overrides=vehicle.get('ai_overrides_count', 0),
                     matched_native_textures=vehicle.get('native_hd_matched'), variants={})
        for variant, bundle in vehicle['variants'].items():
            path = 'web/public/' + bundle['hd']['file']
            current = (ROOT / path).read_bytes()
            previous = git('show', baseline + ':' + path)
            doc, binary = read_glb(current)
            old_doc, old_binary = read_glb(previous)
            decoded = images(doc, binary)
            old_decoded = images(old_doc, old_binary)
            image_views = {im['bufferView'] for im in doc.get('images', [])}
            geometry_equal = len(doc['bufferViews']) == len(old_doc['bufferViews']) and all(
                payload(doc, binary, i) == payload(old_doc, old_binary, i)
                for i in range(len(doc['bufferViews'])) if i not in image_views)
            definition_equal = all(doc.get(key) == old_doc.get(key) for key in
                                   ['nodes', 'meshes', 'accessors', 'materials', 'samplers', 'animations'])
            texture_links_equal = (len(doc['textures']) == len(old_doc['textures']) and all(
                source(doc, i) == source(old_doc, i) and doc['textures'][i].get('sampler') == old_doc['textures'][i].get('sampler')
                for i in range(len(doc['textures']))))
            body_images = set()
            for material in doc['materials']:
                texture = material.get('pbrMetallicRoughness', {}).get('baseColorTexture')
                if texture and not material.get('extras', {}).get('isWheel'):
                    body_images.add(source(doc, texture['index']))
            data = dict(bytes=len(current), previous_bytes=len(previous), total_triangles=bundle['hd']['total_tris'],
                        image_count=len(decoded), image_dimensions=dict(Counter(f'{size[0]}x{size[1]}' for size, _ in decoded)),
                        normal_mapped_materials=sum('normalTexture' in mat for mat in doc['materials']),
                        identical_decoded_pixels=decoded == old_decoded,
                        identical_geometry_buffers=geometry_equal, identical_definitions=definition_equal,
                        identical_texture_links=texture_links_equal,
                        identical_to_HEAD=git('rev-parse', 'HEAD:' + path).decode().strip() == git('hash-object', path).decode().strip())
            entry['variants'][variant] = data
            if variant == 'stock' and vehicle['index'] in [0, 1, 10, 11]:
                selected = sorted(body_images, key=lambda i: decoded[i][0][0] * decoded[i][0][1], reverse=True)[:3]
                tile = Image.new('RGB', (1100, 255), '#242933')
                draw = ImageDraw.Draw(tile)
                draw.text((12, 8), f"{entry['number']}. {entry['name']} | AI overrides: {entry['ai_body_overrides']} | stock", fill='white')
                for column, index in enumerate(selected):
                    im = Image.open(io.BytesIO(payload(doc, binary, doc['images'][index]['bufferView']))).convert('RGBA')
                    original_size = im.size
                    thumb = ImageOps.contain(im, (345, 198), Image.Resampling.LANCZOS)
                    x = 12 + column * 365
                    tile.paste(thumb, (x, 32), thumb)
                    draw.text((x, 233), f'Embedded body texture: {original_size[0]} x {original_size[1]}', fill='white')
                tiles.append(tile)
        rows.append(entry)
    result = dict(baseline=baseline, scope='36 HD models; decoded pixels, geometry, definitions and texture links', vehicles=rows)
    destination = ROOT / 'assets_extracted/diagnostics'
    destination.mkdir(parents=True, exist_ok=True)
    (destination / 'vehicle_visual_audit.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    sheet = Image.new('RGB', (1100, 255 * len(tiles)))
    for i, tile in enumerate(tiles):
        sheet.paste(tile, (0, 255 * i))
    sheet.save(destination / 'vehicle_texture_comparison.jpg', quality=95)
    models = [model for row in rows for model in row['variants'].values()]
    keys = ['identical_decoded_pixels', 'identical_geometry_buffers', 'identical_definitions', 'identical_texture_links', 'identical_to_HEAD']
    summary = {key: sum(model[key] for model in models) for key in keys}
    print(json.dumps(dict(models=len(models), embedded_images=sum(m['image_count'] for m in models), **summary), indent=2))
    return all(all(model[key] for key in keys) for model in models)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline', default='c26b54f^', help='Revision before lossless GLB compression')
    raise SystemExit(0 if audit(parser.parse_args().baseline) else 1)
