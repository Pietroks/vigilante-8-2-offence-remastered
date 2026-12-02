"""El Guerrero near-view geometry, fitted to the original assembly and UVs."""
import math
from collections import Counter
import numpy as np


def bucket():
    return dict(pos=[], nrm=[], col=[], uv=[], has_uv=False)


def triangle(b, points, color=(1., 1., 1.), normals=None, uvs=None):
    points = np.asarray(points, dtype=float)
    n = np.cross(points[1]-points[0], points[2]-points[0])
    n /= max(float(np.linalg.norm(n)), 1e-12)
    b['pos'].extend(map(tuple, points))
    b['nrm'].extend(map(tuple, normals if normals is not None else [n]*3))
    b['col'].extend([color]*3)
    if b['has_uv']:
        b['uv'].extend(map(tuple, uvs))


def material(builder, name, color, metal, rough):
    # Different named profiles must not alias the builder's shared untextured key.
    index = len(builder.materials)
    builder.materials.append(dict(name=name, doubleSided=True,
        pbrMetallicRoughness=dict(baseColorFactor=[*color, 1.],
            metallicFactor=metal, roughnessFactor=rough)))
    return index


def polygon_loop(triangles):
    edges = Counter()
    for tri in triangles:
        keys = [tuple(np.round(p, 7)) for p in tri]
        for a, b in zip(keys, keys[1:]+keys[:1]):
            edges[tuple(sorted((a,b)))] += 1
    boundary = [edge for edge,count in edges.items() if count == 1]
    if not boundary:
        raise ValueError('Window has no perimeter')
    adjacency = {}
    for a,b in boundary:
        adjacency.setdefault(a,[]).append(b); adjacency.setdefault(b,[]).append(a)
    if any(len(v)!=2 for v in adjacency.values()):
        raise ValueError('Window perimeter is not a closed manifold loop')
    loop=[boundary[0][0]]; previous=None
    while True:
        current=loop[-1]
        nxt=next(v for v in adjacency[current] if v!=previous)
        if nxt==loop[0]: break
        if nxt in loop: raise ValueError('Window perimeter self intersects')
        loop.append(nxt);previous=current
    return np.asarray(loop)


def rebuild_windows(builder, buckets):
    groups = {k:[] for k in ['left','right','front','rear']}
    for mi,b in list(buckets.items()):
        m=builder.materials[mi]
        if b['has_uv'] or (not m.get('extras',{}).get('isGlass') and m['pbrMetallicRoughness']['metallicFactor']<.8): continue
        kept = {key:[] for key in ['pos','nrm','col','uv']}; kept['has_uv']=False
        for i in range(0,len(b['pos']),3):
            tri=np.array(b['pos'][i:i+3]); c=tri.mean(0)
            if .66<c[1]<1.25 and -1.05<c[2]<.8:
                key=('left' if c[0]<0 else 'right') if abs(c[0])>.65 else ('front' if c[2]>0 else 'rear')
                groups[key].append(tri)
            else:
                for key in ['pos','nrm','col']:kept[key].extend(b[key][i:i+3])
        buckets[mi]=kept
    glass_index=material(builder,'guerrero_curved_smoked_glass',(.085,.125,.15),.12,.19)
    builder.materials[glass_index]['extras']={'isGlass':True,'remasterSurface':dict(
        color='#1e303b',metalness=0,roughness=.28,clearcoat=.08,
        clearcoatRoughness=.22,reflectivity=.2,envMapIntensity=.2)}
    glass=buckets.setdefault(glass_index,bucket())
    gasket=buckets.setdefault(material(builder,'guerrero_window_gaskets',(.018,.022,.024),.05,.7),bucket())
    trim=buckets.setdefault(material(builder,'guerrero_window_trim',(.32,.34,.33),.7,.29),bucket())
    panes=[]
    for name,tris in groups.items():
        if not tris: raise ValueError('Missing native '+name+' window')
        outer=polygon_loop(tris); center=outer.mean(0)
        normal=np.cross(outer[1]-outer[0],outer[2]-outer[0]);normal/=np.linalg.norm(normal)
        outward=np.array([np.sign(center[0]),.3,0]) if name in ['left','right'] else np.array([0,.3,1 if name=='front' else -1])
        if np.dot(normal,outward)<0:normal=-normal;outer=outer[::-1]
        # Preserve the native footprint. Fit a continuous gasket and trim inside it.
        rings=[outer, center+(outer-center)*.975+normal*.006,
               center+(outer-center)*.94+normal*.009,
               center+(outer-center)*.91-normal*.009]
        for j in range(3):
            dest=trim if j==1 else gasket
            for i in range(len(outer)):
                k=(i+1)%len(outer)
                triangle(dest,[rings[j][i],rings[j][k],rings[j+1][k]])
                triangle(dest,[rings[j][i],rings[j+1][k],rings[j+1][i]])
        # Concentric curved pane, so reflections follow the glass instead of a flat triangle.
        edge=rings[-1]; previous=edge
        for j in range(1,7):
            t=j/7;ring=center+(edge-center)*(1-t)+normal*(.012*math.sin(math.pi*t)-.009*t)
            for i in range(len(edge)):
                k=(i+1)%len(edge)
                triangle(glass,[previous[i],previous[k],ring[k]],normals=[normal]*3)
                triangle(glass,[previous[i],ring[k],ring[i]],normals=[normal]*3)
            previous=ring
        for i in range(len(edge)):
            triangle(glass,[previous[i],previous[(i+1)%len(edge)],center-normal*.009],normals=[normal]*3)
        panes.append(dict(name=name,perimeter_vertices=len(outer)))
    return panes


def crown_roof(builder, buckets):
    """A shallow pressed-steel crown, with zero displacement at the native edges."""
    for mi,b in buckets.items():
        if builder.materials[mi].get('name','').startswith('guerrero_'):continue
        if b['has_uv']:continue
        for i,p in enumerate(b['pos']):
            x,y,z=p
            if 1.16<y<1.24 and -.71<z<.15 and abs(x)<.76:
                weight=max(0,1-(x/.76)**2)*max(0,math.sin(math.pi*(z+.71)/.86))
                b['pos'][i]=(x,y+.045*weight,z)
                b['nrm'][i]=(0.,1.,0.)


def rounded_wheel(builder, buckets, segments=48):
    """Replace the octagonal tire and flat sprite planes, retaining each face's UV map."""
    all_points=np.array([p for b in buckets.values() for p in b['pos']])
    lo,hi=all_points.min(0),all_points.max(0);cy,cz=(lo[1:]+hi[1:])/2
    radius=(hi[1]-lo[1])/2
    result={}
    textured=[(mi,b) for mi,b in buckets.items() if b['has_uv']]
    rubber_mi=next((i for i,m in enumerate(builder.materials) if m.get('name')=='guerrero_tire_rubber'),None)
    if rubber_mi is None:
        rubber_mi=material(builder,'guerrero_tire_rubber',(1,1,1),0,.82)
        builder.materials[rubber_mi]['extras']={'isWheel':True,
            'remasterSurface':dict(metalness=0,roughness=.82,clearcoat=0,envMapIntensity=.25)}
    rubber=result.setdefault(rubber_mi,bucket())
    # Rounded shoulders and curved tread, all within original tire bounds.
    profile=[(lo[0],.88),(lo[0]+.025,.97),(lo[0]+.065,1),
             (hi[0]-.065,1),(hi[0]-.025,.97),(hi[0],.88)]
    for j in range(len(profile)-1):
        xa,ra=profile[j];xb,rb=profile[j+1]
        for i in range(segments):
            aa=2*math.pi*i/segments;ab=2*math.pi*(i+1)/segments
            def point(x,r,a):return (x,cy+radius*r*math.cos(a),cz+radius*r*math.sin(a))
            def norm(a):
                n=np.array([-(rb-ra)*radius,(xb-xa)*math.cos(a),(xb-xa)*math.sin(a)])
                return n/max(np.linalg.norm(n),1e-10)
            a,b,c,d=point(xa,ra,aa),point(xb,rb,aa),point(xb,rb,ab),point(xa,ra,ab)
            triangle(rubber,[a,b,c],(.055,.06,.065),[norm(aa),norm(aa),norm(ab)])
            triangle(rubber,[a,c,d],(.055,.06,.065),[norm(aa),norm(ab),norm(ab)])
    for mi,b in textured:
        positions=np.array(b['pos']);uvs=np.array(b['uv'])
        transform=np.linalg.lstsq(np.column_stack([positions[:,1:],np.ones(len(positions))]),uvs,rcond=None)[0]
        x=float(positions[:,0].mean());sign=-1 if x<(lo[0]+hi[0])/2 else 1
        dest=result.setdefault(mi,bucket());dest['has_uv']=True
        # Recess the original rim into the sidewall, retaining sprite orientation.
        radial=[0,.35,.57,.64,.72,.86,.90]
        depth=[-.035,-.045,-.045,-.008,-.012,0,0]
        for j in range(len(radial)-1):
            for i in range(segments):
                aa=2*math.pi*i/segments;ab=2*math.pi*(i+1)/segments
                def point(k,a):
                    r=radial[k]*radius
                    return np.array([x+sign*depth[k],cy+r*math.cos(a),cz+r*math.sin(a)])
                a,bp,c,d=point(j,aa),point(j+1,aa),point(j+1,ab),point(j,ab)
                def emit(points):
                    tex=np.column_stack([np.array(points)[:,1:],np.ones(3)])@transform
                    triangle(dest,points,uvs=tex)
                if j==0:emit([a,bp,c])
                else:emit([a,bp,c]);emit([a,c,d])
    return result


def add_native_details(builder,buckets,emit_tube,source):
    """Raised grille, bumper edge, bed ribs and original round reflector housings."""
    trim_index=material(builder,'guerrero_detail_metal',(.27,.29,.28),.75,.28)
    trim=buckets.setdefault(trim_index,bucket())
    # Extrude the original textured lamp panels: their UVs determine the exact
    # reflector arrangement, rather than introducing a guessed lamp design.
    # The two bodies use disjoint TIM ranges; fit by artwork, not by a guessed
    # correspondence between the Hotrod label and a particular front design.
    early_front=any(key[0]==('veh',1) and mi in source for key,mi in builder._mat_cache.items())
    lamp_id=1 if early_front else 18
    panels=0
    for key,mi in list(builder._mat_cache.items()):
        if key[0]!=('veh',lamp_id) or mi not in source:continue
        original=source[mi];dest=buckets[mi]
        for i in range(0,len(original['pos']),3):
            points=np.array(original['pos'][i:i+3])+[0,0,.014]
            triangle(dest,points,color=original['col'][i],normals=original['nrm'][i:i+3],uvs=original['uv'][i:i+3])
        for sign in [-1,1]:
            tris=[np.array(original['pos'][i:i+3]) for i in range(0,len(original['pos']),3)
                  if np.mean(original['pos'][i:i+3],axis=0)[0]*sign>0]
            if not tris:continue
            loop=polygon_loop(tris)
            for i,p in enumerate(loop):
                emit_tube(trim,p+[0,0,.012],loop[(i+1)%len(loop)]+[0,0,.012],.009,(1,1,1),segs=6)
            panels+=1
    # The central grille and paired lamps already exist in the native UV art.
    if early_front:
        grille=(-.64,.63,.285,.66,2.665)
        # Hotrod's broad grille has vertical ribs.
        gx0,gx1,gy0,gy1,gz=grille
        for i in range(1,15):
            x=gx0+(gx1-gx0)*i/15
            emit_tube(trim,(x,gy0,gz),(x,gy1,gz),.009,(1,1,1),segs=6)
    else:
        # Stock's native paired round lamps and four horizontal grille bars.
        gx0,gx1,gy0,gy1,gz=(-.3,.3,.27,.51,2.795)
        for i in range(4):
            y=gy0+(gy1-gy0)*(i+.5)/4
            emit_tube(trim,(gx0,y,gz),(gx1,y,gz),.008,(1,1,1),segs=6)
    # Pickup bed pressing ribs remain within the native floor and rear wall.
    floor_materials=[mi for key,mi in builder._mat_cache.items() if key[0] in [('veh',8),('veh',24)] and mi in buckets]
    floor_triangles=[np.array(buckets[mi]['pos'][i:i+3]) for mi in floor_materials
                     for i in range(0,len(buckets[mi]['pos']),3)]
    if not floor_triangles:
        raise ValueError('Missing native pickup bed surface')
    def floor_height(x,z):
        heights=[]
        for tri in floor_triangles:
            matrix=np.vstack([tri[:,0],tri[:,2],np.ones(3)])
            if abs(np.linalg.det(matrix))<1e-9:continue
            weights=np.linalg.solve(matrix,[x,z,1])
            if np.min(weights)>=-1e-6:heights.append(float(weights@tri[:,1]))
        return min(heights) if heights else None
    for x in np.linspace(-.66,.66,9):
        previous=None
        for z in np.linspace(-2.94,-1.08,17):
            height=floor_height(x,z)
            current=(x,height+.002,z) if height is not None else None
            # Follow the actual subdivided floor and stop at wheel-well steps.
            if previous is not None and current is not None and abs(previous[1]-current[1])<.04:
                emit_tube(trim,previous,current,.005,(.6,.6,.6),segs=5)
            previous=current
    return dict(grille_bars=14 if early_front else 4,lamp_panels=panels,bed_ribs=9)
