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
    def test_flat_bed_material_protects_shared_edges_from_curved_subdivision(self):
        import numpy as np
        from remaster_vehicles import subdivide_buckets_pn
        a=(0,0,0);b=(1,0,0);c=(0,0,1);d=(1,0,1)
        data={0:dict(pos=[a,b,c,c,b,d],nrm=[(0,1,0),(.4,.9,0),(0,.9,.4),(0,.9,.4),(.4,.9,0),(.3,.9,.3)],
                     col=[(1,1,1)]*6,uv=[],has_uv=False)}
        protected=subdivide_buckets_pn(data,levels=2,crease_deg=80,curvature_weight=.2,flat_materials={0})
        linear=subdivide_buckets_pn(data,levels=2,curvature_weight=0)
        np.testing.assert_array_equal(protected[0]['pos'],linear[0]['pos'])
        curved=subdivide_buckets_pn(data,levels=2,crease_deg=80,curvature_weight=.2)
        self.assertGreater(float(np.abs(np.array(curved[0]['pos'])-protected[0]['pos']).max()),1e-4)

    def test_guerrero_rounded_tires_keep_native_bounds_uvs_and_nonmetallic_rubber(self):
        import numpy as np
        from guerrero_geometry import rounded_wheel
        from remaster_vehicles import GlbBuilder
        source = PROJECT_ROOT / 'web/public/assets/vehicles/ps1/el_guerrero_stock.glb'
        doc, binary = read_glb(source.read_bytes())
        wheel = next(n for n in doc['nodes'] if n['name'].startswith('wheel_fl'))
        buckets = {}
        for primitive in doc['meshes'][wheel['mesh']]['primitives']:
            data = {}
            for name, attr in [('pos','POSITION'),('nrm','NORMAL'),('col','COLOR_0'),('uv','TEXCOORD_0')]:
                if attr not in primitive['attributes']:data[name]=[];continue
                a=doc['accessors'][primitive['attributes'][attr]];v=doc['bufferViews'][a['bufferView']]
                width=2 if name=='uv' else 3
                data[name]=np.frombuffer(binary,'<f4',a['count']*width,a.get('byteOffset',0)+v.get('byteOffset',0)).reshape(-1,width).tolist()
            data['has_uv']=bool(data['uv']);buckets[primitive['material']]=data
        builder=GlbBuilder(hd_mode=True);builder.materials=doc['materials']
        result=rounded_wheel(builder,buckets)
        old=np.array([p for b in buckets.values() for p in b['pos']])
        new=np.array([p for b in result.values() for p in b['pos']])
        np.testing.assert_allclose(new.min(0),old.min(0),atol=1e-6)
        np.testing.assert_allclose(new.max(0),old.max(0),atol=1e-6)
        for b in result.values():
            self.assertEqual(len(b['pos']),len(b['nrm']))
            self.assertTrue(np.isfinite(b['pos']).all())
            np.testing.assert_allclose(np.linalg.norm(b['nrm'],axis=1),1,atol=1e-5)
            if b['has_uv']:self.assertEqual(len(b['pos']),len(b['uv']))
        rubber=next(m for m in builder.materials if m.get('name')=='guerrero_tire_rubber')
        self.assertEqual(rubber['pbrMetallicRoughness']['metallicFactor'],0)
        self.assertGreater(rubber['pbrMetallicRoughness']['roughnessFactor'],.7)

    def test_four_wheel_rest_pose_is_rigid_and_levels_both_axles(self):
        import numpy as np
        from remaster_vehicles import _align_four_wheel_rest_pose, _rotate_rest_point
        body = {0: {'pos': [(0, 1, 0), (1, 2, 3)], 'nrm': [(0, 1, 0)]}}
        wheels = []
        for name, x, y, z in [('wheel_fl', 1, .7, 2), ('wheel_fr', -1, .7, 2),
                               ('wheel_rl', 1, .5, -2), ('wheel_rr', -1, .5, -2)]:
            wheels.append((name, {0: {'pos': [(0, -.5, 0), (0, .5, 0)], 'nrm': [(0, 1, 0)]}}, (x,y,z), 0))
        pitch, result = _align_four_wheel_rest_pose(body, [], wheels)
        self.assertTrue(0 < pitch < .1)
        lows = [min(p[1] + origin[1] for p in buckets[0]['pos']) for _,buckets,origin,_ in result]
        self.assertLess(max(lows)-min(lows), 1e-10)
        self.assertAlmostEqual(float(np.linalg.norm(np.array(body[0]['pos'][1])-body[0]['pos'][0])), 11**.5)
        for original, current in zip(wheels, result):
            np.testing.assert_allclose(current[2], _rotate_rest_point(original[2], pitch))
            self.assertAlmostEqual(float(np.linalg.norm(current[1][0]['nrm'][0])), 1)

    def test_weathered_paint_is_rough_and_nonmetallic_without_exaggerated_relief(self):
        import numpy as np
        from remaster_vehicles import generate_pbr_maps
        image = Image.new('RGB', (64, 32), '#716759')
        normal, mr = generate_pbr_maps(image, surface_profile={'role': 'weathered_paint'})
        data = np.array(mr)
        self.assertEqual(int(data[:, :, 2].max()), 0)
        self.assertTrue(155 < int(data[:, :, 1].mean()) < 180)
        self.assertLess(int(np.abs(np.array(normal)[:, :, :2].astype(int) - 127).max()), 20)

    def test_protected_label_can_blend_its_background_without_changing_the_native_center(self):
        from tempfile import TemporaryDirectory
        from remaster_vehicles import load_ai_override_texture
        with TemporaryDirectory() as directory:
            source = Path(directory) / 'restored.png'
            Image.new('RGB', (64, 64), 'red').save(source)
            native = Image.new('RGB', (64, 64), 'blue')
            restored = load_ai_override_texture(source, native, max_dim=64,
                native_regions=[{'rect': [.125, .125, .875, .875], 'feather_fraction': .2}])
            self.assertEqual(restored.getpixel((32, 32))[:3], (0, 0, 255))
            self.assertEqual(restored.getpixel((8, 8))[:3], (255, 0, 0))
            transition = restored.getpixel((11, 32))
            self.assertTrue(0 < transition[0] < 255 and 0 < transition[2] < 255)

    def test_native_structure_lock_rejects_generated_large_shapes_and_palette_changes(self):
        import numpy as np
        from tempfile import TemporaryDirectory
        from remaster_vehicles import load_ai_override_texture
        with TemporaryDirectory() as directory:
            source = Path(directory) / 'invented.png'
            Image.new('RGB', (256, 256), 'red').save(source)
            native = Image.new('RGB', (32, 16), '#135b9a')
            for x in range(16, 32):
                for y in range(16):
                    native.putpixel((x, y), (230, 190, 15))
            restored = load_ai_override_texture(source, native, max_dim=64, lock_native_structure=True)
            expected = native.resize(restored.size, Image.Resampling.LANCZOS)
            self.assertLessEqual(int(np.abs(np.array(restored)[:, :, :3].astype(int) - np.array(expected).astype(int)).max()), 6)

    def test_native_labels_are_restored_exactly_even_when_the_generated_label_differs(self):
        import numpy as np
        from tempfile import TemporaryDirectory
        from remaster_vehicles import load_ai_override_texture
        with TemporaryDirectory() as directory:
            source = Path(directory) / 'wrong_label.png'
            Image.new('RGB', (64, 32), 'red').save(source)
            native = Image.new('RGB', (64, 32), 'blue')
            for x in range(16, 48):
                for y in range(8, 24):
                    native.putpixel((x, y), (255 if x % 4 else 0, 255, 0))
            restored = load_ai_override_texture(source, native, max_dim=64,
                native_regions=[{'rect': [.25, .25, .75, .75]}])
            self.assertTrue(np.array_equal(np.array(restored)[8:24, 16:48, :3], np.array(native)[8:24, 16:48]))
            self.assertEqual(restored.getpixel((0, 0))[:3], (255, 0, 0))

    def test_authored_paint_is_dielectric_and_decals_do_not_become_relief(self):
        import numpy as np
        from remaster_vehicles import generate_pbr_maps
        image = Image.new('RGB', (64, 32), 'orange')
        for x in range(32, 64):
            for y in range(32):
                image.putpixel((x, y), (255, 255, 255))
        normal, mr = generate_pbr_maps(image, is_ai=True, surface_profile={'role': 'paint'})
        data = np.array(mr)
        self.assertEqual(int(data[:, :, 2].max()), 0)
        self.assertTrue(75 < int(data[:, :, 1].mean()) < 100)
        self.assertLess(int(np.abs(np.array(normal)[:, :, :2].astype(int) - 127).max()), 16)
        _, legacy = generate_pbr_maps(image, is_ai=True)
        self.assertGreater(int(np.array(legacy)[:, 40:, 2].mean()), 100)

    def test_authored_regions_separate_glass_lenses_from_chrome(self):
        import numpy as np
        from remaster_vehicles import generate_pbr_maps
        image = Image.new('RGB', (32, 32), 'white')
        _, mr = generate_pbr_maps(image, surface_profile={'role': 'chrome',
            'regions': [{'role': 'glass', 'rect': [0, 0, 0.5, 1]}]})
        data = np.array(mr)
        self.assertEqual(int(data[:, :16, 2].max()), 0)
        self.assertGreater(int(data[:, 16:, 2].min()), 230)
        with self.assertRaises(ValueError):
            generate_pbr_maps(image, surface_profile={'role': 'paint',
                'regions': [{'role': 'chrome', 'rect': [-1, 0, 1, 1]}]})

    def test_vehicle_surface_metadata_is_opt_in_and_hd_only(self):
        from remaster_vehicles import GlbBuilder
        profile = {'glass': {'roughness': .16, 'envMapIntensity': .5},
                   'untextured': {'metalness': 0, 'roughness': .38},
                   'chrome_untextured': {'metalness': .94, 'roughness': .22}}
        for hd in [True, False]:
            builder = GlbBuilder(hd_mode=hd, surface_profiles=profile)
            index = builder.get_material(None, None, False, False, False, 0, False, is_glass=True)
            self.assertEqual('remasterSurface' in builder.materials[index].get('extras', {}), hd)
            metal_index = builder.get_material(None, None, True, False, False, 0, False)
            paint_index = builder.get_material(None, None, False, False, False, 0, False)
            if hd:
                self.assertEqual(builder.materials[metal_index]['extras']['remasterSurface']['metalness'], .94)
                self.assertEqual(builder.materials[paint_index]['extras']['remasterSurface']['metalness'], 0)
        builder = GlbBuilder(hd_mode=True)
        index = builder.get_material(None, None, False, False, False, 0, False, is_glass=True)
        self.assertNotIn('remasterSurface', builder.materials[index].get('extras', {}))

    def test_per_texture_limits_keep_main_detail_and_bound_small_parts(self):
        from tempfile import TemporaryDirectory
        from unittest.mock import patch
        from remaster_vehicles import prepare_texture_bundles
        with TemporaryDirectory() as directory:
            root = Path(directory)
            for i in range(2):
                Image.new('RGB', (512, 512), 'red').save(root / f'tex_{i:02d}.png')
            native = [Image.new('RGBA', (32, 16), 'white')] * 2
            maps = (Image.new('RGB', (1, 1)), Image.new('RGB', (1, 1)))
            with patch('remaster_vehicles.generate_pbr_maps', return_value=maps):
                result, count = prepare_texture_bundles(native, True, ai_override_dir=root,
                    ai_texture_limits={'1': {'max_dim': 384, 'max_pixels': 384 * 128}})
            self.assertEqual(count, 2)
            self.assertGreater(result[0]['albedo'].width, result[1]['albedo'].width)
            self.assertLessEqual(result[1]['albedo'].width, 384)
            # Integer dimensions may round slightly above the requested area.
            self.assertLessEqual(result[1]['albedo'].width * result[1]['albedo'].height, 384 * 128 * 1.01)
            self.assertEqual(result[0]['albedo'].width, result[0]['albedo'].height * 2)
            self.assertEqual(result[1]['albedo'].width, result[1]['albedo'].height * 2)

    def test_vehicle_wheel_overrides_take_priority_without_changing_shared_wheels(self):
        from tempfile import TemporaryDirectory
        from unittest.mock import patch
        from remaster_vehicles import prepare_texture_bundles
        with TemporaryDirectory() as directory:
            root = Path(directory)
            shared, local = root / 'shared', root / 'local'
            shared.mkdir(); local.mkdir()
            Image.new('RGB', (16, 16), 'blue').save(shared / 'wheel_00.png')
            Image.new('RGB', (16, 16), 'yellow').save(shared / 'wheel_01.png')
            Image.new('RGB', (16, 16), 'red').save(local / 'wheel_00.png')
            native = [Image.new('RGBA', (16, 16), 'green')] * 2
            maps = (Image.new('RGB', (1, 1)), Image.new('RGB', (1, 1)))
            with patch('remaster_vehicles.generate_pbr_maps', return_value=maps):
                common, _ = prepare_texture_bundles(native, True, is_wheel_lib=True,
                                                    ai_override_dir=shared, ai_prefix='wheel')
                selected, count = prepare_texture_bundles(native, True, is_wheel_lib=True,
                    ai_override_dir=local, ai_prefix='wheel', fallback_ai_override_dir=shared, ai_max_dim=384)
            self.assertEqual(count, 2)
            self.assertEqual(selected[0]['albedo'].size, (384, 384))
            self.assertEqual(selected[0]['albedo'].getpixel((10, 10))[:3], (255, 0, 0))
            self.assertEqual(selected[1]['albedo'].getpixel((10, 10))[:3], (255, 255, 0))
            self.assertEqual(common[0]['albedo'].getpixel((10, 10))[:3], (0, 0, 255))

    def test_generated_texture_import_preserves_native_aspect_and_cutout(self):
        from tempfile import TemporaryDirectory
        from remaster_vehicles import load_ai_override_texture
        with TemporaryDirectory() as directory:
            source = Path(directory) / 'generated.png'
            Image.new('RGB', (512, 512), 'red').save(source)
            native = Image.new('RGBA', (32, 16), (0, 0, 0, 0))
            for x in range(8, 24):
                for y in range(4, 12):
                    native.putpixel((x, y), (255, 255, 255, 255))
            imported = load_ai_override_texture(source, native)
            self.assertEqual(imported.width, imported.height * 2)
            self.assertEqual(imported.getpixel((0, 0))[3], 0)
            self.assertEqual(imported.getpixel((imported.width // 2, imported.height // 2))[3], 255)

    def test_special_behavior_claims_match_retail_instructions_without_certifying_full_parity(self):
        from audit_special_behaviors import audit
        records = audit()
        self.assertEqual(len(records), 18)
        self.assertTrue(all(not record['full_behavior_verified'] for record in records))
        self.assertTrue(all(len(record['source_sha256']) == 64 for record in records))
        self.assertEqual(records[11]['evidence'][1]['claim'], 'child_every_16_ticks')

    def test_special_audio_audit_separates_launch_and_collision_for_all_eighteen_overlays(self):
        from audit_specials import read_special_audit, reachable, word
        audit = read_special_audit()
        self.assertEqual(len(audit), 18)
        manifest = json.loads((PROJECT_ROOT / 'web/public/assets/audio/audio_manifest.json').read_text())
        for vehicle, record in zip(manifest['vehicles'], audit):
            data = (PROJECT_ROOT / 'extracted' / record['source']).read_bytes()
            reached = reachable(data, record['fire_entry'])
            self.assertEqual(vehicle['special_recipe']['fire_samples'], record['fire_samples'])
            for call in record['fire_samples']:
                self.assertIn(call['offset'], reached)
                self.assertEqual(word(data, call['offset']) >> 26, 3)
                self.assertIn(str(call['id']), vehicle['samples'])
            self.assertFalse(record['behavior_verified'])
        self.assertEqual([c['id'] for c in audit[0]['fire_samples']], [3])
        self.assertEqual([c['id'] for c in audit[5]['fire_samples']], [4])
        self.assertEqual([c['id'] for c in audit[13]['fire_samples']], [4])
        self.assertTrue(any(c['id'] == 66 and c['phase'] == 'other' for c in audit[0]['sound_calls']))

    def test_xa_demux_uses_subheader_channels_and_rejects_truncated_or_corrupt_sectors(self):
        from extract_native_media import split_xa_channels
        def sector(channel, audio=True, file_id=1):
            raw = bytearray(2352)
            raw[15] = 2
            raw[16:20] = bytes([file_id, channel, 0x64 if audio else 0, 0])
            raw[20:24] = raw[16:20]
            return bytes(raw)
        a, b = sector(4), sector(1)
        streams = split_xa_channels(a + b + sector(0, audio=False) + a + sector(4, file_id=2))
        self.assertEqual(streams, {(1, 4): a + a, (1, 1): b, (2, 4): sector(4, file_id=2)})
        with self.assertRaises(ValueError): split_xa_channels(a[:-1])
        corrupt = bytearray(a); corrupt[20] = 9
        with self.assertRaises(ValueError): split_xa_channels(bytes(corrupt))

    def test_original_outcome_dialogue_and_movies_have_complete_roster_mapping(self):
        from extract_native_media import read_pilots
        manifest = json.loads((PROJECT_ROOT / 'web/public/assets/media/manifest.json').read_text())
        self.assertEqual(len(manifest['voices']), 18)
        self.assertEqual(len(manifest['videos']), 26)
        for pilot, voice in zip(read_pilots(), manifest['voices']):
            self.assertEqual(voice['stem'], pilot['stem'])
            self.assertEqual(voice['vehicle_index'], pilot['vehicle_index'])
            self.assertEqual([c['channel'] for c in voice['clips']], list(range(6)))
            for clip in voice['clips']:
                self.assertEqual(clip['outcome'], 'loss' if clip['channel'] % 2 else 'win')
                self.assertAlmostEqual(clip['duration'], clip['sector_count'] * 4032 / 37800, delta=0.15)
        self.assertEqual([v['vehicle_index'] for v in manifest['videos'] if v['kind'] == 'ending'],
                         [12, 14, 15, 9, 4, 6, 13, 3, 8, 7, 10, 16, 0, 1, 2])
        exe = (PROJECT_ROOT / 'extracted/SLUS_008.68').read_bytes()
        instruction = lambda addr: struct.unpack_from('<I', exe, addr - 0x80010000 + 0x800)[0]
        # Native channel calculation: (random*3 >> 15)*2 + outcome.
        self.assertEqual(instruction(0x80013278), 0x00021840)
        self.assertEqual(instruction(0x8001327C), 0x00621821)
        self.assertEqual(instruction(0x80013280), 0x00031BC3)
        self.assertEqual(instruction(0x80013288), 0x00031840)
        self.assertEqual(instruction(0x80013290), 0x00652821)

    def test_vehicle_ratings_are_four_bytes_as_read_by_the_original_menu(self):
        from remaster_vehicles import read_vehicle_roster_from_exe
        from extract_vehicles import read_vehicle_roster_from_exe as read_legacy
        exe = (PROJECT_ROOT / 'extracted/SLUS_008.68').read_bytes()
        shell = (PROJECT_ROOT / 'extracted/SHELL/SHELL.DLL').read_bytes()
        self.assertEqual(struct.unpack_from('<I', shell, 0x6E9C)[0], 0x9044002C)  # lbu a0,44(v0)
        self.assertEqual(struct.unpack_from('<I', shell, 0x7178)[0], 0x2A420004)  # four ratings
        modern, legacy = read_vehicle_roster_from_exe(), read_legacy()
        manifest = json.loads((PROJECT_ROOT / 'web/public/assets/vehicles/manifest.json').read_text())
        for i, vehicle in enumerate(modern):
            keys = ['top_speed', 'acceleration', 'armor', 'avoidance']
            expected = list(exe[0x54280 + i * 48 + 44:0x54280 + i * 48 + 48])
            self.assertEqual([vehicle['raw_stats'][k] for k in keys], expected)
            self.assertEqual([legacy[i]['raw_stats'][k] for k in keys], expected)
            self.assertEqual(manifest['vehicles'][i]['raw_stats'], vehicle['raw_stats'])

    def test_native_presentation_exports_preserve_every_pose_pixel(self):
        from extract_presentation import read_poses
        _, images = read_poses()
        output = PROJECT_ROOT / 'web/public/assets/presentation'
        manifest = json.loads((output / 'manifest.json').read_text())
        self.assertEqual(len(manifest['pilots']), 18)
        for i, image in enumerate(images):
            with Image.open(output / f'portrait_{i:02d}.png') as exported:
                self.assertEqual(exported.convert('RGBA').tobytes(), image.tobytes())
            if i < 54:
                colored = sum(1 for r, g, b, a in image.getdata() if a > 200 and max(r, g, b) - min(r, g, b) > 20)
                self.assertGreater(colored, 50, f'Pose {i} lost its color layer')
        self.assertEqual(manifest['kind'], 'native_selection_portraits')
        self.assertTrue(all('/portrait_' in p['poses'][0] for p in manifest['pilots']))
        self.assertEqual([p['vehicle_index'] for p in manifest['pilots']], list(range(18)))

    def test_every_pose_contains_both_matte_and_aligned_mdec_color_data(self):
        from extract_presentation import read_pose_records
        data, records = read_pose_records()
        self.assertEqual(len(records), 55)
        for record in records:
            self.assertEqual(record['color_offset'] % 4, 0)
            self.assertGreater(record['color_offset'], record['mask_offset'])
            self.assertEqual(record['color_data'][2:4], b'\0\x38')
            self.assertEqual(struct.unpack_from('<H', record['color_data'], 6)[0], 2)
            self.assertEqual(data[record['color_offset']:record['color_offset'] + 8], record['color_data'][:8])

    def test_native_face_icon_frames_and_faction_panels_are_exported(self):
        from extract_presentation import read_pilot_icons, read_faction_panels
        output = PROJECT_ROOT / 'web/public/assets/presentation'
        manifest = json.loads((output / 'manifest.json').read_text())
        for index, frames in enumerate(read_pilot_icons()):
            for frame, expected in enumerate(frames):
                path = PROJECT_ROOT / 'web/public' / manifest['pilots'][index]['icons'][frame]
                with Image.open(path) as image:
                    self.assertEqual(image.size, (32, 32))
                    self.assertEqual(image.convert('RGBA').tobytes(), expected.tobytes())
        for i, expected in enumerate(read_faction_panels()):
            with Image.open(output / f'faction_{i}.png') as image:
                self.assertEqual(image.size, (240, 421))
                self.assertEqual(image.convert('RGB').tobytes(), expected.tobytes())

    def test_native_pilot_profiles_supply_official_special_names(self):
        from extract_presentation import read_pilot_profiles
        profiles = read_pilot_profiles()
        self.assertEqual(len(profiles), 18)
        self.assertEqual(profiles[1]['special_name'], "Wheel O' Fortune")
        self.assertEqual(profiles[5]['special_name'], 'Super Invasion')
        self.assertEqual(profiles[12]['special_name'], 'Collector')
        self.assertEqual(profiles[17]['special_name'], 'Tribal Magic')
        manifest = json.loads((PROJECT_ROOT / 'web/public/assets/presentation/manifest.json').read_text())
        for pilot, original in zip(manifest['pilots'], profiles):
            self.assertEqual(pilot['special_name'], original['special_name'])
            self.assertEqual(pilot['biography'], original['biography'])
            self.assertGreater(len(original['biography']), 400)
            self.assertNotIn('\\CFFF', original['biography'])

    def test_wheel_fortune_native_projectile_selection_and_models(self):
        dll = (PROJECT_ROOT / 'extracted/SHARED/TBOLT.DLL').read_bytes()
        self.assertEqual(struct.unpack_from('<I', dll, 0x548)[0], 0x30510003)
        self.assertEqual(struct.unpack_from('<I', dll, 0x54C)[0], 0x2E310001)
        self.assertEqual(struct.unpack_from('<I', dll, 0x568)[0], 0x24060003)
        self.assertEqual(struct.unpack_from('<I', dll, 0x574)[0], 0x24060002)
        manifest = json.loads((PROJECT_ROOT / 'web/public/assets/combat/combat_manifest.json').read_text())
        for variant in ['stock', 'upgraded']:
            for form, part in [('regular', 3), ('rare', 2)]:
                model = manifest['projectiles'][f'wheel_fortune_{variant}_{form}']
                self.assertEqual(model['root_part'], part)
                self.assertEqual(model['bank_index'], 1)
                self.assertEqual(model['native_source'], 'SHARED/COMMON.EXP' if variant == 'stock' else 'SHARED/HOTRODS.EXP')
                for quality in ['ps1', 'hd']:
                    glb, _ = read_glb((PROJECT_ROOT / 'web/public' / model[quality]).read_bytes())
                    self.assertTrue(glb['meshes'])

    def test_music_labels_follow_native_pointer_table_and_disc_track_offset(self):
        from extract_presentation import read_music_metadata
        tracks = read_music_metadata()
        self.assertEqual(tracks[0]['title'], '02 • V8 Theme')
        self.assertEqual(tracks[1]['title'], '03 • Boogie Fever')
        self.assertEqual(tracks[14]['title'], '16 • Future Two')
        self.assertIsNone(tracks[15]['title_source'])
        exe = (PROJECT_ROOT / 'extracted/SLUS_008.68').read_bytes()
        # Native playback adds 2 to the title index for the retail game disc.
        instruction = struct.unpack_from('<I', exe, 0x8001D8A4 - 0x80010000 + 0x800)[0]
        self.assertEqual(instruction, 0x24060002)
        manifest = json.loads((PROJECT_ROOT / 'web/public/assets/audio/audio_manifest.json').read_text())
        self.assertEqual([t['title'] for t in manifest['music']], [t['title'] for t in tracks])

    def test_durability_endpoints_match_native_armor_interpolation(self):
        from remaster_vehicles import read_vehicle_roster_from_exe
        roster = read_vehicle_roster_from_exe()
        self.assertEqual(len(roster), 18)
        for vehicle in roster:
            stats = vehicle['raw_stats']
            self.assertEqual(stats['hp_base'], stats['hp_stock'])
            self.assertEqual(stats['hp_armor_max'], stats['hp_upgraded'])
            self.assertGreater(stats['hp_armor_max'], stats['hp_base'])
        code = (PROJECT_ROOT / 'extracted/SLUS_008.68').read_bytes()
        instruction = lambda address: struct.unpack_from('<I', code, address - 0x80010000 + 0x800)[0]
        self.assertEqual(instruction(0x8003CC70) & 0xffff, 24)
        self.assertEqual(instruction(0x8003CC74) & 0xffff, 26)
        self.assertEqual((instruction(0x8003CCA8) & 0x03ffffff) << 2 | 0x80000000, 0x8003C404)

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
