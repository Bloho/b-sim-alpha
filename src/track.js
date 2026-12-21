import { Box3, BufferGeometry, BufferAttribute, Vector3, Matrix4, Euler, Ray, DoubleSide } from 'three'
import { MeshBVH } from 'three-mesh-bvh'

// Coordinates in the orthographic survey. One scan unit spans 50 survey pixels.
// Fit the published 280 m main straight between its estimated tangent points.
export const SCALE = (280 * 50) / Math.hypot(1275 - 462, 506 - 911)
export const metres = SCALE / 50
export function world(u, v) {
  return [(u - 800) * metres, (v - 600) * metres]
}
export const start = [...world(1060, 620), Math.atan2(-2, 1)]
// An inset perimeter around the irregular scan, including both road cutoffs.
export const perimeter = [
  [55, 570],
  [160, 419],
  [315, 240],
  [420, 130],
  [530, 65],
  [650, 72],
  [820, 110],
  [945, 86],
  [1250, 128],
  [1370, 156],
  [1459, 212],
  [1480, 260],
  [1430, 423],
  [1335, 558],
  [1250, 611],
  [1270, 720],
  [1010, 856],
  [993, 912],
  [887, 940],
  [775, 995],
  [700, 1060],
  [480, 1112],
  [293, 1050],
  [218, 954],
  [150, 722],
].map((p) => world(...p))

// Body coordinates in metres. Positive Z points through the windscreen.
const box = (x, y, z, w, h, l) =>
  new Box3(new Vector3(x - w / 2, y - h / 2, z - l / 2), new Vector3(x + w / 2, y + h / 2, z + l / 2))
export const hull = [
  box(0, 1.7, -0.04, 2.55, 2.82, 11.32),
  box(0, 1.83, 5.81, 2.43, 2.37, 0.38),
  box(0, 0.65, 5.81, 2.46, 0.65, 0.38),
  box(0, 1.76, -5.94, 2.48, 2.62, 0.48),
  box(0, 1.71, -6.22, 2.09, 2.06, 0.12),
  box(0, 3.25, -0.21, 2.22, 0.3, 10.98),
  box(1.4, 2.22, 5.43, 0.23, 0.445, 0.13),
  box(-1.4, 2.18, 6.17, 0.23, 0.445, 0.16),
  box(1.36, 2.58, 5.48, 0.31, 0.34, 0.2),
  box(-1.36, 2.56, 5.9, 0.31, 0.27, 0.74),
]
const matrix = new Matrix4(),
  orientation = new Euler()
export function poseMatrix(s) {
  return matrix
    .makeRotationFromEuler(orientation.set(-s.pitch, s.yaw, s.roll, 'YXZ'))
    .setPosition(s.x, s.y, s.z)
}
export function inside(x, z) {
  let hit = false
  for (let i = 0, j = perimeter.length - 1; i < perimeter.length; j = i++) {
    const [a, b] = perimeter[i],
      [c, d] = perimeter[j]
    if (b > z !== d > z && x < a + ((c - a) * (z - b)) / (d - b)) hit = !hit
  }
  return hit
}
export function enclosed(s) {
  const a = Math.cos(s.yaw),
    b = Math.sin(s.yaw)
  for (const z of [-6.42, 0, 6.42])
    for (const x of [-1.54, 1.54]) {
      if (!inside(s.x + a * x + b * z, s.z - b * x + a * z)) return false
    }
  return true
}

// Clip a candidate triangle to the footprint of one body box. Its height
// *inside* the box matters, not the height of a distant vertex uphill.
function clip(poly, axis, bound, sign) {
  if (!poly.length) return poly
  const result = []
  let a = poly[poly.length - 1]
  for (const b of poly) {
    const from = (a[axis] - bound) * sign >= 0,
      to = (b[axis] - bound) * sign >= 0
    if (from !== to) result.push(a.clone().lerp(b, (bound - a[axis]) / (b[axis] - a[axis])))
    if (to) result.push(b)
    a = b
  }
  return result
}
const wall = { blocked: true }
const bounds = new Box3(),
  inverse = new Matrix4()

export class Terrain {
  constructor(parts) {
    let nv = 0,
      ni = 0
    for (const p of parts) {
      nv += p.attributes.position.count
      ni += p.index.count
    }
    const vertices = new Float32Array(nv * 3),
      indices = new Uint32Array(ni)
    nv = ni = 0
    for (const p of parts) {
      vertices.set(p.attributes.position.array, nv * 3)
      for (const id of p.index.array) indices[ni++] = id + nv
      nv += p.attributes.position.count
    }
    this.geometry = new BufferGeometry()
    this.geometry.setAttribute('position', new BufferAttribute(vertices, 3))
    this.geometry.setIndex(new BufferAttribute(indices, 1))
    this.tree = new MeshBVH(this.geometry)
    this.ray = new Ray(new Vector3(), new Vector3(0, -1, 0))
  }
  height(x, z, ceiling = 60) {
    this.ray.origin.set(x, ceiling, z)
    return this.tree.raycastFirst(this.ray, DoubleSide)?.point.y
  }
  blocked(s) {
    return this.contact(s) === wall
  }
  contact(s) {
    const pose = poseMatrix(s)
    let contact = null
    for (const shape of hull) {
      if (!this.tree.intersectsBox(shape, pose)) continue
      // Mirrors, glass line and roof are outside the skid region.
      if (shape.min.y > 0.55) return wall
      bounds.copy(shape).applyMatrix4(pose)
      inverse.copy(pose).invert()
      const solid = this.tree.shapecast({
        intersectsBounds: (box) => bounds.intersectsBox(box),
        intersectsTriangle: (tri) => {
          let poly = [tri.a, tri.b, tri.c].map((v) => v.clone().applyMatrix4(inverse))
          for (const axis of ['x', 'z']) {
            poly = clip(poly, axis, shape.min[axis], 1)
            poly = clip(poly, axis, shape.max[axis], -1)
          }
          if (!poly.length || poly.every((v) => v.y > shape.max.y)) return false
          for (const point of poly) {
            const depth = point.y - shape.min.y
            if (depth > 0.22) return true
            if (depth <= 0) continue
            if (!contact || depth > contact.depth + 0.001) {
              contact = { depth, x: point.x, z: point.z, count: 1 }
            } else if (depth >= contact.depth - 0.001) {
              // Distribute support across flat ridges rather than twisting
              // the body about whichever vertex the BVH returned first.
              contact.count++
              contact.x += (point.x - contact.x) / contact.count
              contact.z += (point.z - contact.z) / contact.count
              contact.depth = Math.max(contact.depth, depth)
            }
          }
          return false
        },
      })
      if (solid) return wall
    }
    return contact
  }
}
