import { mass, cg } from './spec.js'
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
const follow = (val, to, tau, dt) => to + (val - to) * Math.exp(-dt / tau)
// Output/input speed ratios follow Chrono CityBus plus its 5:1 bevel reduction.
const gears = [0, 0.29, 0.54, 0.71, 1, 1.33, 1.54]
const rpmScale = 60 / (2 * Math.PI)
const points = [
  [0, 0],
  [400, 365],
  [620, 540],
  [800, 735],
  [1000, 1010],
  [1200, 1100],
  [1600, 1100],
  [1850, 1098],
  [2000, 1017],
  [2200, 925],
  [2350, 700],
  [2460, 0],
]
function fullTorque(rpm) {
  for (let i = 1; i < points.length; i++) {
    const [speed, nm] = points[i]
    if (rpm <= speed) {
      const [prev, start] = points[i - 1]
      return start + ((nm - start) * (rpm - prev)) / (speed - prev)
    }
  }
  return 0
}
// The differential carrier turns at the mean of the driven hubs. Both the
// engine and the wheel meshes use these same angular velocities (rad/s).
export function gearRatio(s) {
  return s.mode < 0 ? -18.6 : s.mode === 0 ? 0 : 5 / gears[s.gear]
}
function shaftRPM(s) {
  return 0.5 * (s.wheels[2].omega + s.wheels[3].omega) * gearRatio(s) * rpmScale
}
export function spinDriveline(s, dt) {
  for (const w of s.wheels) {
    const forward = s.speed - s.spin * w.x
    const sideways = s.side + s.spin * (w.z - cg)
    w.omega = (forward * Math.cos(w.angle) + sideways * Math.sin(w.angle)) / w.rollingRadius
    w.rotation += w.omega * dt
  }
  s.shaftRPM = shaftRPM(s)
  if (s.locked) {
    if (s.shaftRPM < 620 && !(s.manual && s.gear > 1)) s.locked = false
    else s.rpm = Math.max(0, s.shaftRPM)
  }
}

export function drivetrain(s, dt, input) {
  const u = Math.abs(s.speed)
  if (s.crank > 0) {
    s.crank = Math.max(0, s.crank - dt)
    if (!s.crank) {
      s.engine = true
      s.rpm = 805
    }
  }
  if (input.gas && s.engine && s.mode && !s.parking) s.hold = false
  if (input.brake && u < 0.08) s.hold = true
  const pedal = input.gas && s.engine && !input.brake ? 1 : 0
  s.throttle = follow(s.throttle, pedal, pedal ? 0.095 : 0.045, dt)
  s.boost = follow(
    s.boost,
    s.throttle * clamp((s.rpm - 580) / 660, 0, 1),
    s.throttle > 0.5 ? 0.57 : 0.21,
    dt,
  )
  s.shift = Math.max(0, s.shift - dt)
  s.shiftLock = Math.max(0, s.shiftLock - dt)
  const throttle = s.throttle
  let turbine = shaftRPM(s)
  const manual = s.manual && s.mode === 1 && s.gear > 1
  if (!s.manual && s.mode === 1 && s.engine && !s.shiftLock) {
    const high = 1500 + 415 * throttle
    const low = 800 + 180 * throttle
    if (turbine > high && s.gear < 6) s.shiftTo(s.gear + 1)
    else if (turbine < low && s.gear > 1 && (turbine * gears[s.gear]) / gears[s.gear - 1] < high - 75)
      s.shiftTo(s.gear - 1)
  }
  // Re-read the actual gear on the shift tick. A slipping clutch lets the
  // crank synchronize across the ratio change without discontinuous pitch.
  turbine = shaftRPM(s)
  const ratio = gearRatio(s)
  const transfer = 1 - 0.93 * Math.sin((Math.PI * s.shift) / 0.52) ** 2
  const engaged = s.mode !== 0 && s.engine
  const slip = clamp(1 - turbine / Math.max(s.rpm, 400), 0, 1)
  const fueling = throttle * (0.71 + 0.29 * s.boost) * transfer
  const torque = fullTorque(s.rpm) * fueling
  const idle = clamp((629 - s.rpm) * 12, 0, 350)
  const friction = 26 + 0.000013 * s.rpm ** 2
  // Integrate crank speed under converter load. The fluid coupling allows
  // creep and launch torque multiplication, then locks as slip closes.
  const converter = engaged && !s.hold ? Math.min(1270, 0.00051 * s.rpm * s.rpm * Math.sqrt(slip)) : 0
  const acceleration = (torque + idle - friction - converter) / (3.35 + 1.2 * slip)
  const free = s.rpm + acceleration * rpmScale * dt
  const blend = engaged
    ? manual
      ? 1
      : s.gear > 1
        ? clamp((turbine - 700) / 325, 0, 1)
        : clamp((turbine - 1170) / 490, 0, 1)
    : 0
  s.locked = engaged && !s.shift && (manual || blend === 1 || (s.locked && turbine > 820))
  const lock = s.locked ? 1 : blend
  const sync = manual ? Math.max(0, turbine) : Math.max(620, turbine + throttle * 310 * (1 - lock))
  if (!s.engine) s.rpm = follow(s.rpm, s.crank ? 255 + 45 * Math.sin(43 * s.clock) : 0, 0.17, dt)
  else if (s.locked) s.rpm = Math.max(0, turbine)
  else if (s.shift) s.rpm = follow(s.rpm, sync, 0.11, dt)
  else s.rpm = clamp(free * (1 - lock) + follow(s.rpm, sync, 0.06, dt) * lock, 0, 2480)
  if (manual && !s.shift && s.engine && s.rpm < 390) {
    s.stall = true
    s.engine = false
    s.locked = false
    s.send('stall')
  }
  // Fuel injection is audible as soon as the pedal changes. Turbo boost
  // and the rotating inertia still take time to build torque.
  s.load = s.engine ? (0.72 * pedal + 0.28 * throttle) * (0.82 + 0.18 * s.boost) * transfer : 0
  if (!engaged || !s.engine || s.hold) return 0
  const clutch = lock * (torque - friction) + (1 - lock) * converter * (1 + 0.88 * slip)
  const wheelForce = (clutch * ratio * 0.926 * transfer) / s.wheels[2].rollingRadius
  const traction = 0.83 * (s.wheels[2].load + s.wheels[3].load)
  return clamp(wheelForce, -traction, traction) / mass
}
