import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { simplify, weld } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
await MeshoptSimplifier.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const bus = await io.read('Bloho_test_bus.glb')
// simplify the cabin only. the outer panels need those sharp normals
const original = await io.read('Bloho_test_bus.glb')
await bus.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.21, error: 0.0008 }))
const originals = new Map(
  original
    .getRoot()
    .listMeshes()
    .map((m) => [m.getName(), m.listPrimitives()[0]]),
)
for (const mesh of bus.getRoot().listMeshes()) {
  const p = mesh.listPrimitives()[0],
    src = originals.get(mesh.getName())
  if (
    !['carpaint', 'windowglass', 'mirror', 'redglass', 'orangeglass', 'clearglass'].includes(
      p.getMaterial().getName(),
    )
  )
    continue
  function copy(ac) {
    return bus
      .createAccessor()
      .setBuffer(bus.getRoot().listBuffers()[0])
      .setType(ac.getType())
      .setArray(ac.getArray().slice())
  }
  p.setIndices(copy(src.getIndices()))
  for (const key of src.listSemantics()) p.setAttribute(key, copy(src.getAttribute(key)))
}
await io.write('public/bus.glb', bus)
