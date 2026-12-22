import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { BufferGeometry, BufferAttribute, Matrix4 } from 'three'
import { Terrain, SCALE } from '../src/track.js'
export async function loadMap() {
  const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read('public/track.glb')
  const geos = []
  for (const node of doc.getRoot().listNodes()) {
    if (!node.getMesh()) continue
    const p = node.getMesh().listPrimitives()[0]
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(p.getAttribute('POSITION').getArray(), 3))
    g.setIndex(new BufferAttribute(p.getIndices().getArray(), 1))
    g.applyMatrix4(new Matrix4().fromArray(node.getWorldMatrix()))
      .scale(SCALE, SCALE, SCALE)
      .translate(4 * SCALE, 4 * SCALE, -8 * SCALE)
    geos.push(g)
  }
  return new Terrain(geos)
}
