"""Build the authored Livingston replacement mesh and integrate its HD variants.

Geometry is authored in web/tools/buildLivingston.mjs; native PS1 assets remain
the source of axle centers and handling dimensions, not the replacement mesh.
"""
from pathlib import Path
import json
import subprocess

import numpy as np
from PIL import Image, ImageColor

from optimize_glb import read_glb
from remaster_vehicles import GlbBuilder, generate_pbr_maps

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'assets_remastered/custom_models/04_livingston_truck'
PUBLIC = ROOT / 'web/public'
DIAGNOSTICS = ROOT / 'assets_extracted/diagnostics'


def linear_color(value):
    channels = np.array(ImageColor.getrgb(value), dtype=float) / 255
    return np.where(channels <= .04045, channels / 12.92, ((channels + .055) / 1.055) ** 2.4).tolist()


def material_library(builder):
    paint = Image.open(SOURCE / 'paint_albedo.png').convert('RGBA')
    normal, _ = generate_pbr_maps(paint, surface_profile={'role': 'paint'})
    albedo_index = builder.add_png_texture(('authored_paint',), paint)
    normal_index = builder.add_png_texture(('authored_micro_normal',), normal)
    rubber_normal, _ = generate_pbr_maps(paint.resize((256, 256)), surface_profile={'role': 'rubber'})
    rubber_index = builder.add_png_texture(('authored_rubber_normal',), rubber_normal)
    badge = builder.add_png_texture(('authored_badge',), Image.open(SOURCE / 'badge.png').convert('RGBA'))
    definitions = {
        'gold': ('#cc961c', 0, .34), 'brown': ('#663a26', 0, .38), 'ivory': ('#e5d8b9', 0, .35),
        'steel': ('#69717a', .86, .39), 'chrome': ('#b9c5cf', .96, .22),
        'rubber': ('#1c2023', 0, .86), 'glass': ('#233743', 0, .13),
        'black': ('#171d23', .12, .64), 'amber': ('#f68b17', 0, .27),
        'red': ('#ab0f13', 0, .26), 'lamp': ('#f1ebdb', .1, .22),
        'badge': ('#ffffff', 0, .42), 'interior': ('#323436', 0, .87),
    }
    result = {}
    for name, (color, metal, rough) in definitions.items():
        pbr = dict(baseColorFactor=linear_color(color) + [0.78 if name == 'glass' else 1],
                   metallicFactor=metal, roughnessFactor=rough)
        material = dict(name=f'Livingston_{name}', pbrMetallicRoughness=pbr)
        surface = dict(metalness=metal, roughness=rough, clearcoat=0, envMapIntensity=.85)
        if name in ['gold', 'brown', 'ivory']:
            pbr['baseColorTexture'] = {'index': albedo_index}
            material['normalTexture'] = {'index': normal_index, 'scale': .45}
            surface.update(clearcoat=.72, clearcoatRoughness=.18, normalScale=.45)
        if name == 'glass':
            material.update(alphaMode='BLEND', doubleSided=True)
            surface.update(color=color, clearcoat=.15, clearcoatRoughness=.2, envMapIntensity=.6,
                           ior=1.5, reflectivity=.5)
        if name == 'rubber':
            material['normalTexture'] = {'index': rubber_index, 'scale': .8}
            surface['normalScale'] = .8
        if name == 'badge':
            pbr['baseColorTexture'] = {'index': badge}
            material.update(alphaMode='MASK', alphaCutoff=.45, doubleSided=True)
        if name in ['amber', 'red', 'lamp']:
            material['emissiveFactor'] = [x * .14 for x in linear_color(color)]
        material['extras'] = {'remasterSurface': surface}
        if name == 'glass':
            material['extras']['isGlass'] = True
        result[name] = len(builder.materials)
        builder.materials.append(material)
    return result


def add_indexed_node(builder, node, materials):
    primitives = []
    bounds = []
    triangles = 0
    for bucket in node['buckets']:
        position = np.asarray(bucket['position'], dtype='<f4').reshape(-1, 3)
        normal = np.asarray(bucket['normal'], dtype='<f4').reshape(-1, 3)
        uv = np.asarray(bucket['uv'], dtype='<f4').reshape(-1, 2)
        color = np.asarray(bucket['color'], dtype='<f4').reshape(-1, 3)
        if not all(np.isfinite(x).all() for x in [position, normal, uv, color]):
            raise ValueError('Replacement mesh contains non-finite attributes')
        values, indices = np.unique(np.column_stack((position, normal, uv, color)), axis=0, return_inverse=True)
        attributes = {}
        for name, array, kind in [('POSITION', values[:, :3], 'VEC3'), ('NORMAL', values[:, 3:6], 'VEC3'),
                                  ('TEXCOORD_0', values[:, 6:8], 'VEC2'), ('COLOR_0', values[:, 8:11], 'VEC3')]:
            array = np.asarray(array, dtype='<f4')
            view = builder._append_bytes(array.tobytes(), target=34962)
            accessor = dict(bufferView=view, componentType=5126, count=len(array), type=kind)
            if name == 'POSITION':
                accessor.update(min=array.min(axis=0).tolist(), max=array.max(axis=0).tolist())
            attributes[name] = len(builder.accessors)
            builder.accessors.append(accessor)
        index_type = '<u2' if len(values) <= 65535 else '<u4'
        view = builder._append_bytes(indices.astype(index_type).tobytes(), target=34963)
        accessor_index = len(builder.accessors)
        builder.accessors.append(dict(bufferView=view, componentType=5123 if index_type == '<u2' else 5125,
                                      count=len(indices), type='SCALAR'))
        primitives.append(dict(attributes=attributes, indices=accessor_index, material=materials[bucket['material']], mode=4))
        triangles += len(indices) // 3
        bounds.extend([position.min(axis=0) + node['translation'], position.max(axis=0) + node['translation']])
    mesh_index = len(builder.meshes)
    builder.meshes.append(dict(name=node['name'], primitives=primitives))
    builder.nodes.append(dict(name=node['name'], mesh=mesh_index, translation=node['translation']))
    return triangles, bounds


def build_variant(vehicle, variant):
    recipe = json.loads((SOURCE / 'recipe.json').read_text())
    rear_extension = float(recipe.get('rear_extension', 0))
    native_path = PUBLIC / vehicle['variants'][variant]['ps1']['file']
    native, _ = read_glb(native_path.read_bytes())
    wheels = [dict(name=n['name'], position=n.get('translation', [0, 0, 0]))
              for n in native['nodes'] if n.get('name', '').startswith('wheel_')]
    if len(wheels) != 6:
        raise ValueError('Livingston needs its six original axle/contact pivots')
    for wheel in wheels:
        if not wheel['name'].startswith('wheel_f'):
            wheel['position'][2] -= rear_extension
    DIAGNOSTICS.mkdir(parents=True, exist_ok=True)
    input_path = DIAGNOSTICS / f'livingston_{variant}_input.json'
    geometry_path = DIAGNOSTICS / f'livingston_{variant}_geometry.json'
    input_path.write_text(json.dumps(dict(variant=variant, wheels=wheels, rearExtension=rear_extension)))
    subprocess.run(['node', str(ROOT / 'web/tools/buildLivingston.mjs'), str(input_path), str(geometry_path)], cwd=ROOT, check=True)
    geometry = json.loads(geometry_path.read_text())
    builder = GlbBuilder(hd_mode=True)
    materials = material_library(builder)
    body_tris = wheel_tris = 0
    bounds = []
    for node in geometry['nodes']:
        count, extents = add_indexed_node(builder, node, materials)
        if node['name'].startswith('wheel_'):
            wheel_tris += count
        else:
            body_tris += count
        bounds.extend(extents)
    # HD-only attachment points for the new hood, cab roof and rear frame.
    roof = 4.28 if variant == 'upgraded' else 4.11
    hardpoints = dict(bumper=[0, 1.12, 4.03], mg=[-1.45, 2.03, 3.16], cannon=[0, 2.61, 2.72],
                      rockets=[1.46, 2.73, .7], homing=[-.72, roof, .25], mortar=[0, roof, -1.24],
                      mines=[0, 1.15, -4.0-rear_extension-(.2 if rear_extension else 0)], special=[.72, roof, .25])
    for name, position in hardpoints.items():
        builder.add_empty_node('hardpoint_' + name, tuple(position))
    dimensions = np.max(bounds, axis=0) - np.min(bounds, axis=0)
    count = body_tris + wheel_tris
    if not 20000 <= count <= 70000:
        raise ValueError(f'Replacement geometry outside 20k–70k triangle budget: {count}')
    if not (dimensions[0] < 5.1 and dimensions[1] < 5 and dimensions[2] < 10.5):
        raise ValueError(f'Replacement geometry exceeds vehicle envelope: {dimensions}')
    path = PUBLIC / f'assets/vehicles/hd/livingston_truck_{variant}.glb'
    builder.save_glb(path)
    return dict(file=path.relative_to(PUBLIC).as_posix(), body_tris=body_tris, wheel_tris=wheel_tris,
                total_tris=count, shared_wheels=6, thrusters=0,
                dimensions=dict(zip(['width', 'height', 'length'], (round(float(x), 3) for x in dimensions))),
                file_size=path.stat().st_size, geometry_source='authored', texture_images=len(builder.images),
                primitive_count=sum(len(m['primitives']) for m in builder.meshes),
                rear_extension=rear_extension, wheel_anchors=wheels,
                collision_center_z=float((np.max(bounds, axis=0)[2] + np.min(bounds, axis=0)[2]) / 2)), hardpoints


def rebuild_livingston():
    recipe = SOURCE / 'recipe.json'
    if not recipe.is_file():
        raise FileNotFoundError('Missing authored Livingston recipe')
    manifest_path = PUBLIC / 'assets/vehicles/manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    vehicle = manifest['vehicles'][4]
    for variant in ['stock', 'upgraded']:
        meta, points = build_variant(vehicle, variant)
        vehicle['variants'][variant]['hd'] = meta
        vehicle['hardpoints'][variant]['hd'] = points
    vehicle['visual_rebuild'] = dict(version=1, source='authored rounded geometry', recipe='tools/remake_livingston.py')
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    print('Integrated new Livingston geometry for stock and Hotrod; native PS1 geometry and stats preserved.')


if __name__ == '__main__':
    rebuild_livingston()
