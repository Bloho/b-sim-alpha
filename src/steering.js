import { Mesh, Vector3 } from 'three'

// The handwheel, horn, badge and switches share material meshes with the dash.
// Split only their triangles, keeping vertex attributes in the original buffers.
export function separateWheel(mesh, parts) {
  const g = mesh.geometry,
    p = g.attributes.position
  const rotating = [],
    fixed = []
  const onRim = (i) => {
    const x = p.getX(i) - 72.44,
      y = p.getY(i) + 155.9,
      z = p.getZ(i) + 511
    return Math.abs(y * 0.978 - z * 0.208) < 7 && Math.hypot(x, z * 0.978 + y * 0.208) < 29
  }
  const ids = g.index.array
  for (let k = 0; k < ids.length; k += 3) {
    const dest = onRim(ids[k]) && onRim(ids[k + 1]) && onRim(ids[k + 2]) ? rotating : fixed
    dest.push(ids[k], ids[k + 1], ids[k + 2])
  }
  if (!rotating.length) return
  const rim = g.clone()
  rim.setIndex(rotating)
  g.setIndex(fixed)
  const part = new Mesh(rim, mesh.material)
  part.position.copy(mesh.position)
  part.rotation.copy(mesh.rotation)
  part.scale.copy(mesh.scale)
  parts.push(part)
}
const pivot = new Vector3(72.44, -155.9, -511)
const axis = new Vector3(0, -0.978, 0.208).normalize()
export function steer(parts, angle) {
  for (const mesh of parts) {
    // Visual ratio only. Full road-wheel lock is unchanged.
    mesh.quaternion.setFromAxisAngle(axis, angle * 10.5)
    mesh.position.copy(pivot).applyQuaternion(mesh.quaternion).negate().add(pivot)
  }
}
