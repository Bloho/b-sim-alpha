import { radius, cg, front, rear, sprung, gravity as g, halfTrack, cornerMass, tunes } from './spec.js'

// Seven vertical DOF: sprung heave/pitch/roll, plus heave and roll of each
// axle beam. Each tire carries load only in compression. Rear twins are
// separate contact patches on a shared spindle.
export function makeAxles(s) {
  s.axles = [front, rear].map((z, i) => {
    const half = halfTrack[i],
      m = cornerMass[i]
    const [l, r] = s.wheels.slice(2 * i, 2 * i + 2)
    const axle = {
      z,
      half,
      m,
      l,
      r,
      heave: 0,
      spin: 0,
      y: (l.ground + r.ground) * 0.5,
      tilt: (l.ground - r.ground) / (2 * half),
      inertia: 2 * m * half * half * 0.78,
    }
    for (const w of [l, r]) {
      w.axle = axle
      w.hub = w.ground
      w.load = (w.share * sprung + m) * g
      w.staticSquash = w.load / ((i ? 2 : 1) * 1.15e6)
      w.rollingRadius = radius - w.staticSquash
      w.velocity = w.deflection = w.rate = 0
      w.touch = true
      wheelAxis(s, w)
      w.flex = w.brakeFlex = 0
      for (const p of w.patches) {
        p.compression = w.staticSquash
        p.load = w.load / w.patches.length
      }
    }
    return axle
  })
  s.cgY = s.y + cg * Math.sin(s.pitch)
}
// The axle centre slides along chassis Y. Its only other freedom is
// rotation around chassis Z. Resolve both hub positions from this one beam.
// a.y is the axle centre height minus loaded radius, a.tilt is rise / span.
function beamAngle(s, a) {
  return Math.asin(Math.max(-0.98, Math.min(0.98, a.tilt / Math.cos(s.pitch))))
}
export function hubPosition(s, w, out) {
  const a = w.axle
  const cp = Math.cos(s.pitch),
    sp = Math.sin(s.pitch)
  const angle = beamAngle(s, a)
  const centreHeight = a.y + w.rollingRadius - s.y - sp * w.z
  const lateral = w.x * Math.cos(angle) - (centreHeight * Math.tan(s.roll)) / cp
  const forward = cp * w.z - (sp * (centreHeight + w.x * a.tilt)) / cp
  const c = Math.cos(s.yaw),
    sn = Math.sin(s.yaw)
  return out.set(
    s.x + c * lateral + sn * forward,
    a.y + w.rollingRadius + w.x * a.tilt,
    s.z - sn * lateral + c * forward,
  )
}

// Keep the wheel pins inside the mechanical bump and rebound limits even
// if the road drops away or a single wheel strikes a tall edge.
function constrainBeam(s, a) {
  const cp = Math.cos(s.pitch),
    cr = Math.cos(s.roll)
  const rest = a.l.rollingRadius
  const neutral = s.y + a.z * Math.sin(s.pitch) + rest * (cp * cr - 1)
  const lean = cp * Math.sin(s.roll)
  const limit = (x) => Math.max(-0.24, Math.min(0.17, x))
  const left = limit(a.y - neutral + a.half * (a.tilt - lean))
  const right = limit(a.y - neutral - a.half * (a.tilt - lean))
  const y = neutral + (left + right) / 2
  const tilt = lean + (left - right) / (2 * a.half)
  if (Math.abs(y - a.y) > 1e-8) {
    const v = a.heave - s.heave - (a.z - cg) * s.pitchRate
    if (v * (a.y - y) > 0) a.heave -= v
    if ((a.spin - s.rollRate) * (a.tilt - tilt) > 0) a.spin = s.rollRate
  }
  a.y = y
  a.tilt = tilt
}

function stops(d) {
  const extra = Math.max(0, Math.abs(d) - 0.098)
  return Math.sign(d) * extra * (110000 + 5.6e6 * extra)
}
function support(w, a, side) {
  w.hub = a.y + side * a.half * a.tilt
  w.rate = a.heave + side * a.half * a.spin
  let force = 0
  for (const p of w.patches) {
    const depth = w.staticSquash + p.height - w.hub - a.tilt * p.offset
    p.compression = Math.max(0, Math.min(0.089, depth))
    p.load = depth > 0 ? Math.max(0, 1.15e6 * depth - 4200 * (w.rate + a.spin * p.offset)) : 0
    force += p.load
  }
  w.load = force
  w.touch = force > 1
}
export function suspension(s, dt) {
  const tune = tunes[s.tune],
    omega = 2 * Math.PI * tune.hz
  const h = dt / 4
  s.bump *= Math.exp(-17 * dt)
  for (let k = 0; k < 4; k++) {
    let force = -sprung * g,
      roll = sprung * s.ay * 0.96,
      pitch = sprung * s.ax * 1.1
    if (s.skid) {
      const { x, z, normal } = s.skid
      force += normal
      roll += normal * x
      pitch += normal * (z - cg)
    }
    for (const a of s.axles) {
      const z = a.z - cg
      support(a.l, a, 1)
      support(a.r, a, -1)
      for (const w of [a.l, a.r]) {
        const cp = Math.cos(s.pitch)
        const body =
          s.cgY +
          w.x * Math.sin(s.roll) * cp +
          z * Math.sin(s.pitch) +
          w.rollingRadius * (cp * Math.cos(s.roll) - 1)
        w.deflection = w.hub + s.lift - body
        w.velocity = w.rate - s.heave - s.rollRate * w.x - s.pitchRate * z
        s.bump = Math.max(s.bump, Math.abs(w.velocity))
      }
      for (const w of [a.l, a.r]) {
        const m = w.share * sprung,
          d = w.deflection,
          v = w.velocity
        // Progressive pressure rise of the air bag near full jounce.
        const spring = m * (g + (omega * omega * d) / Math.max(0.54, 1 - d / 0.42))
        // Digressive compression/rebound valving. Fast bumps open the bypass.
        const shock =
          (m * 2 * omega * tune.damping * (v > 0 ? 0.84 : 1.21) * v) /
          (1 + Math.abs(v) * (v > 0 ? 2.7 : 1.1))
        const antiroll = tune.bar * m * (a.l.deflection - a.r.deflection) * w.side
        const f = spring + shock + antiroll + stops(d - s.lift)
        w.suspensionForce = f
        force += f
        roll += f * w.x
        pitch += f * z
      }
      const l = a.l.load - a.l.suspensionForce - a.m * g,
        r = a.r.load - a.r.suspensionForce - a.m * g
      a.heave += (h * (l + r)) / (2 * a.m)
      a.spin += (h * (l - r) * a.half) / a.inertia
      a.y += h * a.heave
      a.tilt += h * a.spin
    }
    s.heave += (h * force) / sprung
    s.rollRate += (h * roll) / (sprung * 1.45)
    s.pitchRate += (h * pitch) / (sprung * 10.9)
    s.cgY += h * s.heave
    s.roll += h * s.rollRate
    s.pitch += h * s.pitchRate
    s.y = s.cgY - cg * Math.sin(s.pitch)
    for (const a of s.axles) constrainBeam(s, a)
  }
  for (const a of s.axles) {
    support(a.l, a, 1)
    support(a.r, a, -1)
  }
  updateTires(s, dt)
  s.contact = s.wheels.filter((w) => w.touch).length / 4
}

// Camber follows the rigid beam, plus the steering axis geometry up front.
// Patch shear and bushing compliance relax over time as loads come off.
// Steering pivots in the pitched beam frame. Twin rear tires share one
// spindle direction, even on combined grades and cross slopes.
export function wheelAxis(s, w) {
  const angle = beamAngle(s, w.axle)
  const cs = Math.cos(w.angle),
    sn = Math.sin(w.angle)
  const dx = cs * Math.cos(angle),
    dy = cs * Math.sin(angle)
  const cp = Math.cos(s.pitch),
    sp = Math.sin(s.pitch)
  w.heading = Math.atan2(sp * dy + cp * sn, dx)
  w.camber =
    Math.asin(Math.max(-1, Math.min(1, cp * dy - sp * sn))) - 0.106 * sn - w.side * 0.12 * (1 - cs)
}
function updateTires(s, dt) {
  for (const a of s.axles) {
    const frontAxle = a.z > 0
    const lateral = frontAxle ? s.frontForce : s.rearForce
    const total = a.l.load + a.r.load
    for (const w of [a.l, a.r]) {
      const n = w.patches.length
      wheelAxis(s, w)
      const transfer = total > 0 ? w.load / total : 0
      const fy = total > 0 ? Math.max(-w.load * 0.88, Math.min(w.load * 0.88, lateral * transfer)) : 0
      const relax = 1 - Math.exp(-dt * (16 + Math.abs(s.speed) * 1.6))
      w.flex += (Math.max(-0.032, Math.min(0.032, fy / (n * 8.8e5))) - w.flex) * relax
      w.brakeFlex +=
        (Math.max(-0.018, Math.min(0.018, (s.ax * w.load) / (n * 1.15e7))) - w.brakeFlex) * relax
    }
  }
}
