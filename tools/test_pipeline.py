"""Regression checks for portable extraction and lossless generated assets."""
import io
import json
import struct
import unittest
from pathlib import Path

from PIL import Image

from extract_quests import PROJECT_ROOT, extract_route66_quests
from optimize_glb import compress_png, optimize_glb_bytes, read_glb


class PipelineTests(unittest.TestCase):
    def test_retail_quests_and_missing_bonus_briefings(self):
        quests = extract_route66_quests()
        self.assertEqual([q['required'] for q in quests['factions']], [2, 3, 2])
        self.assertEqual([q['object_ids'] for q in quests['factions']],
                         [[10002, 10003], [10004, 10005, 10006], [10000, 10001]])
        self.assertEqual([p['vehicle_index'] for p in quests['pilots'] if p['source_offset'] is None], [5, 11, 17])
        self.assertIn('Sheila', quests['pilots'][0]['briefing'])
        self.assertIn('Protect Meteor Observatory', quests['factions'][0]['objectives'])

    def test_lossless_channels_including_transparent_rgb(self):
        image = Image.new('RGBA', (64, 64), (91, 75, 39, 0))
        image.putpixel((12, 12), (20, 120, 255, 191))
        source = io.BytesIO(); image.save(source, format='PNG')
        result, mime = compress_png(source.getvalue())
        self.assertIn(mime, ['image/png', 'image/webp'])
        self.assertEqual(Image.open(io.BytesIO(result)).convert('RGBA').tobytes(), image.tobytes())

    def test_buffer_deduplication_preserves_accessor_bytes_and_is_idempotent(self):
        payload = struct.pack('<300f', *range(300))
        doc = {'asset': {'version': '2.0', 'generator': 'V8-test'},
               'buffers': [{'byteLength': len(payload) * 2}],
               'bufferViews': [{'buffer': 0, 'byteOffset': i * len(payload), 'byteLength': len(payload)} for i in range(2)],
               'accessors': [{'bufferView': 1, 'componentType': 5126, 'count': 100, 'type': 'VEC3'}]}
        encoded = json.dumps(doc).encode(); encoded += b' ' * (-len(encoded) % 4)
        binary = payload * 2
        source = (struct.pack('<3I', 0x46546C67, 2, 28 + len(encoded) + len(binary))
                  + struct.pack('<2I', len(encoded), 0x4E4F534A) + encoded
                  + struct.pack('<2I', len(binary), 0x004E4942) + binary)
        optimized = optimize_glb_bytes(source)
        self.assertLess(len(optimized), len(source))
        packed, data = read_glb(optimized)
        self.assertEqual(packed['accessors'], doc['accessors'])
        for view in packed['bufferViews']:
            self.assertEqual(data[view['byteOffset']:view['byteOffset'] + view['byteLength']], payload)
        self.assertEqual(optimize_glb_bytes(optimized), optimized)

    def test_all_manifest_asset_references_exist(self):
        root = PROJECT_ROOT / 'web/public'
        def check(value):
            if isinstance(value, dict):
                for child in value.values(): check(child)
            elif isinstance(value, list):
                for child in value: check(child)
            elif isinstance(value, str) and value.lstrip('/').startswith('assets/'):
                self.assertTrue((root / value.lstrip('/')).is_file(), value)
        for path in root.rglob('*.json'):
            check(json.loads(path.read_text(encoding='utf-8')))

    def test_generated_glb_ranges_and_webp_extension(self):
        for path in (PROJECT_ROOT / 'web/public').rglob('*.glb'):
            doc, binary = read_glb(path.read_bytes())
            for view in doc.get('bufferViews', []):
                self.assertEqual(view.get('byteOffset', 0) % 4, 0, str(path))
                self.assertLessEqual(view.get('byteOffset', 0) + view['byteLength'], len(binary), str(path))
            for texture in doc.get('textures', []):
                ext = texture.get('extensions', {}).get('EXT_texture_webp')
                if ext:
                    self.assertIn('EXT_texture_webp', doc['extensionsRequired'])
                    self.assertEqual(doc['images'][ext['source']]['mimeType'], 'image/webp')


if __name__ == '__main__':
    unittest.main()
