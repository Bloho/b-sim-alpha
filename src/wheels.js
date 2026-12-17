import * as T from 'three'
import { radius, width, twin } from './spec.js'

// preserve the authored offsets between both rim halves and the tread
// apply the FBX root transform once before fitting the assembly to the axle
export function wheelSets(source, world) {
  source.updateMatrixWorld(true)
  const bake = (name) => {
    const part = source.getObjectByName(name)
    return part.geometry.clone().applyMatrix4(part.matrixWorld)
  }
  const tire = bake('tyre_low')
  const rims = [bake('rim_front_low'), bake('rim_back_low')]
  tire.computeBoundingBox()
  const centre = tire.boundingBox.getCenter(new T.Vector3())
  const size = tire.boundingBox.getSize(new T.Vector3())
  const radial = (2 * radius) / Math.max(size.y, size.z)
  for (const g of [tire, ...rims]) {
    g.translate(-centre.x, -centre.y, -centre.z).scale(width / size.x, radial, radial)
  }
  const rubber = new T.MeshStandardMaterial({ color: 0x191919, roughness: 0.76 })
  // black rubber scatters most light diffusely
  rubber.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      outgoingLight=mix(outgoingLight,vec3(dot(outgoingLight,vec3(.2126,.7152,.0722))),.62);
      #include <opaque_fragment>
    `,
    )
  }
  const satin = new T.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.32, metalness: 0.48 })
  return Array.from({ length: 4 }, (_, i) => {
    const group = new T.Group()
    for (const offset of i < 2 ? [0] : [-twin / 2, twin / 2]) {
      const assembly = new T.Group()
      assembly.position.x = offset
      const g = tire.clone()
      if (i % 2) g.rotateY(Math.PI)
      const tread = new T.Mesh(g, rubber)
      prepareFlex(tread)
      tread.castShadow = tread.receiveShadow = true
      tread.frustumCulled = false
      const hub = new T.Group()
      for (const geometry of rims) {
        const rim = new T.Mesh(geometry, satin)
        if (i % 2) rim.rotation.y = Math.PI
        rim.castShadow = rim.receiveShadow = true
        hub.add(rim)
      }
      assembly.add(tread, hub)
      assembly.tread = tread
      assembly.hub = hub
      group.add(assembly)
    }
    world.add(group)
    return group
  })
}

export function prepareFlex(mesh) {
  const { position, normal } = mesh.geometry.attributes
  position.setUsage(T.DynamicDrawUsage)
  normal.setUsage(T.DynamicDrawUsage)
  mesh.rest = position.array.slice()
  mesh.restNormals = normal.array.slice()
}

// rotate the material and geometry through a contact patch that stays in
// road coordinates. only the tire beyond the rim can bulge, flatten or shear.
// updating the same geometry for all passes keeps the shadows in registration.
export function flexTire(assembly, w, patch) {
  assembly.hub.rotation.x = w.rotation
  flexSurface(assembly.tread, w, patch)
}

export function flexSurface(mesh, w, patch) {
  const c = Math.cos(w.rotation),
    s = Math.sin(w.rotation)
  const { position, normal } = mesh.geometry.attributes
  const p = position.array,
    n = normal.array,
    rest = mesh.rest,
    n0 = mesh.restNormals
  // project the measured road plane into the tilted wheel frame
  const ca = Math.cos(w.camber),
    sa = Math.sin(w.camber)
  const across = patch.bank * ca - sa,
    along = patch.grade,
    vertical = ca + patch.bank * sa
  const compression = patch.compression
  const rise = patch.rise ?? 0
  const bulge = Math.min(0.024, compression * 0.45)
  for (let k = 0; k < p.length; k += 3) {
    const x = rest[k],
      y = c * rest[k + 1] - s * rest[k + 2],
      z = s * rest[k + 1] + c * rest[k + 2]
    let nx = n0[k],
      ny = c * n0[k + 1] - s * n0[k + 2],
      nz = s * n0[k + 1] + c * n0[k + 2]
    const gap = y * vertical + radius + rise - x * across - z * along
    const influence = compression > 0 ? 1 - T.MathUtils.smoothstep(gap, compression, 0.16) : 0
    let dx = 0,
      dy = 0,
      dz = 0
    if (influence > 0) {
      const shoulder = T.MathUtils.smoothstep(Math.abs(x), 0.066, width / 2)
      dx = (w.flex + Math.sign(x) * shoulder * bulge) * influence
      dz = w.brakeFlex * influence
      // Round the transition between flattened tread and unloaded rubber.
      const d = compression - gap + across * dx + along * dz
      dy = ((d + Math.sqrt(d * d + 0.000015)) * 0.5) / vertical
      const flat = T.MathUtils.smoothstep(d, -0.009, 0.009) * (1 - shoulder)
      nx = T.MathUtils.lerp(nx, across, flat)
      ny = T.MathUtils.lerp(ny, -1, flat)
      nz = T.MathUtils.lerp(nz, along, flat)
    }
    p[k] = x + dx
    p[k + 1] = y + dy
    p[k + 2] = z + dz
    n[k] = nx
    n[k + 1] = ny
    n[k + 2] = nz
  }
  position.needsUpdate = normal.needsUpdate = true
}
