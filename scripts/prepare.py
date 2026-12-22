import json, struct, io
import numpy as np

def clean_scan(doc, binary):
    # join seams for the island check only, then keep the piece with the road
    def array(key, dtype, cols):
        ac=doc['accessors'][key]
        view=doc['bufferViews'][ac['bufferView']]
        offset=ac.get('byteOffset',0)+view.get('byteOffset',0)
        return np.frombuffer(binary,dtype,ac['count']*cols,offset).reshape(-1,cols)
    positions,faces,keys=[],[],[]
    nv=0
    for m in doc['meshes']:
        p=m['primitives'][0]
        positions.append(array(p['attributes']['POSITION'],'<f4',3))
        keys.append(p['indices'])
        faces.append(array(p['indices'],'<u4',1).reshape(-1,3)+nv)
        nv+=len(positions[-1])
    _,weld=np.unique(np.round(np.concatenate(positions),4),axis=0,return_inverse=True)
    weld=weld.reshape(-1)
    edges=weld[np.concatenate(faces)]
    roots=np.arange(weld.max()+1)
    while True:
        labels=roots[edges]
        lowest=labels.min(1)
        if (labels==lowest[:,None]).all():
            break
        for k in range(3):
            np.minimum.at(roots,labels[:,k],lowest)
        roots=roots[roots]
    labels=roots[weld]
    main=np.bincount(labels).argmax()
    nv=0
    for key,v,f in zip(keys,positions,faces):
        kept=f[labels[f[:,0]]==main]-nv
        output=array(key,'<u4',1).reshape(-1)
        output[:kept.size]=kept.reshape(-1)
        doc['accessors'][key]['count']=kept.size
        nv+=len(v)

from pathlib import Path
from PIL import Image

def pack(source, target, size):
    data = Path(source).read_bytes()
    length = struct.unpack_from('<I',data,12)[0]
    doc = json.loads(data[20:20+length])
    binary = bytearray(data[28+length:])
    if target=='track':
        clean_scan(doc,binary)
    out = bytearray()
    images = {img['bufferView']:img for img in doc['images']}
    for index, view in enumerate(doc['bufferViews']):
        start = view.get('byteOffset',0)
        chunk = binary[start:start+view['byteLength']]
        if index in images:
            image = Image.open(io.BytesIO(chunk))
            image.thumbnail((size,size),Image.Resampling.LANCZOS)
            encoded = io.BytesIO()
            image.convert('RGB').save(encoded, format='JPEG', quality=94)
            images[index]['mimeType']='image/jpeg'
            chunk = encoded.getvalue()
        view.update(byteOffset=len(out),byteLength=len(chunk))
        out.extend(chunk)
        out.extend(b'\0'*(-len(out)%4))
    if target=='track':
        doc['nodes']=doc['nodes'][:12]
        doc['nodes'][2]['children']=[3]
    doc['buffers'][0]['byteLength']=len(out)
    header = json.dumps(doc,separators=(',',':')).encode()
    header+=b' '*(-len(header)%4)
    with open('public/'+target+'.glb','wb') as f:
        f.write(struct.pack('<4sIII4s',b'glTF',2,len(header)+len(out)+28,len(header),b'JSON'))
        f.write(header)
        f.write(struct.pack('<I4s',len(out),b'BIN\0'))
        f.write(out)

# takeing thne wheel.glb as is
pack('track.glb','track',4096)
