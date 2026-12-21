import { Vector3 } from 'three'
import { enclosed, start } from './track.js'

import { mass, cg, gravity, base, front, rear, halfTrack, twin, radius } from './spec.js'
import { makeAxles, suspension, hubPosition, wheelAxis } from './suspension.js'
import { drivetrain, spinDriveline } from './driveline.js'
export { radius, base, front, rear }
const inertia = mass * 10.85
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
const approach = (x, target, max) => x + clamp(target - x, -max, max)
const damp = (x, target, rate, dt) => target + (x - target) * Math.exp(-rate * dt)
export const levels = [-0.09, -0.045, 0, 0.05, 0.1]
export class Rig {
  constructor(map, send = () => {}) {
    this.map = map
    this.send = send
    this.tune = 'comfort'
    this.reset()
  }
  reset(pos = this.map.start ?? start) {
    const [x, z, yaw] = pos
    Object.assign(this, {
      x,
      z,
      yaw,
      y: this.map.height(x, z),
      speed: 0,
      side: 0,
      spin: 0,
      pitch: 0,
      roll: 0,
      heave: 0,
      pitchRate: 0,
      rollRate: 0,
      steer: 0,
      ax: 0,
      ay: 0,
      slip: 0,
      frontForce: 0,
      rearForce: 0,
      driveForce: 0,
      brakeForce: 0,
      brakeBias: 0.45,
      dragForce: 0,
      steerLimit: 0.69,
      frontSlip: 0,
      soot: 0,
      gear: 1,
      mode: 1,
      rpm: 620,
      shaftRPM: 0,
      locked: false,
      engine: true,
      crank: 0,
      stall: false,
      throttle: 0,
      brake: 0,
      parking: false,
      hold: true,
      pressure: 9.2,
      pump: false,
      level: 2,
      lift: 0,
      valve: 0,
      shift: 0,
      manual: false,
      impact: 0,
      skid: null,
      scrape: 0,
      lastStrike: -1,
      bump: 0,
      shiftLock: 0,
      boost: 0,
      load: 0,
      clock: 0,
      travel: 0,
      contact: 1,
    })
    this.wheels = [front, rear].flatMap((z) =>
      [1, -1].map((side) => ({
        x: side * halfTrack[z === front ? 0 : 1],
        patches: (z === front ? [0] : [-twin / 2, twin / 2]).map((offset) => ({
          offset,
          height: 0,
          bank: 0,
          grade: 0,
          compression: 0,
          load: 0,
        })),
        z,
        side,
        angle: 0,
        rotation: 0,
        omega: 0,
        heading: 0,
        pin: new Vector3(),
        ground: 0,
        deflection: 0,
        velocity: 0,
        share: (z === front ? cg - rear : front - cg) / base / 2,
      })),
    )
    this.probe(true)
    this.fitRoad()
    this.safe = [x, z, yaw]
    makeAxles(this)
    // line up the contact points with the slope before the suspension settles
    this.probe(true)
    makeAxles(this)
  }
  fitRoad() {
    const [a, b, c, d] = this.wheels.map((w) => w.ground)
    this.pitch = Math.atan2((a + b - c - d) / 2, base)
    this.roll = Math.atan2(a + c - b - d, 3.96)
    this.y = (a + b + c + d) / 4 - (this.pitch * (front + rear)) / 2
  }
  ignition() {
    if (this.crank) return
    if (this.engine) {
      this.engine = false
      this.send('stop')
    } else {
      this.crank = 0.95
      this.stall = false
      this.send('start')
    }
  }
  select(mode) {
    if (Math.abs(this.speed) > 0.45 && mode !== 0 && mode !== Math.sign(this.speed))
      return this.send('Stop before changing direction')
    this.locked = false
    this.mode = mode
    if (mode) this.gear = mode < 0 ? 1 : clamp(Math.ceil(Math.abs(this.speed) / 5), 1, 6)
    this.hold = Math.abs(this.speed) < 0.15
    this.send('shift')
  }
  change(dir) {
    if (!this.manual || this.mode !== 1 || this.shift > 0) return
    this.shiftTo(clamp(this.gear + dir, 1, 6))
  }
  shiftTo(gear) {
    if (gear === this.gear) return
    this.locked = false
    this.gear = gear
    this.shift = 0.52
    this.shiftLock = 1.05
    this.send('shift')
  }
  height(dir) {
    if (dir > 0 && this.pressure < 5.6) return this.send('Air pressure low')
    const n = clamp(this.level + dir, 0, 4)
    if (n !== this.level) {
      this.level = n
      this.send(dir > 0 ? 'fill' : 'vent')
    }
  }
  park() {
    this.parking = !this.parking
    this.pressure = Math.max(0, this.pressure - 0.18)
    this.send(this.parking ? 'park' : 'release')
  }
  pneumatics(dt, braking) {
    const target = levels[this.level],
      diff = target - this.lift
    this.valve = Math.abs(diff) < 0.0001 ? 0 : Math.sign(diff)
    if (this.valve === 1 && this.pressure < 5.5) this.valve = 0
    this.lift = approach(
      this.lift,
      target,
      dt * (this.valve === 1 ? 0.037 : this.valve === -1 ? 0.052 : 0),
    )
    if (this.pressure < 7.7) this.pump = true
    if (this.pressure >= 9.6 && this.pump) {
      this.pump = false
      this.send('purge')
    }
    const old = this.brake
    this.brake = damp(old, braking ? 1 : 0, braking ? 5.3 : 9, dt)
    if (old >= 0.16 && this.brake < 0.16) this.send('release')
    this.pressure = clamp(
      this.pressure +
        dt * ((this.pump && this.engine ? 0.27 : 0) - (this.valve === 1 ? 0.276 : 0)) -
        Math.max(0, this.brake - old) * 0.39,
      0,
      9.65,
    )
    if (this.pressure < 4.5 && !this.parking) this.park()
  }
  probe(initial = false) {
    const c = Math.cos(this.yaw),
      s = Math.sin(this.yaw)
    for (const w of this.wheels) {
      if (w.axle) {
        wheelAxis(this, w)
        hubPosition(this, w, w.pin)
      } else w.pin.set(this.x + c * w.x + s * w.z, 0, this.z - s * w.x + c * w.z)
      const { x, z } = w.pin
      const road = this.map.height(x, z, initial ? 60 : w.ground + 0.68)
      if (!Number.isFinite(road) || (!initial && Math.abs(road - w.ground) > 0.42)) return false
      const angle = this.yaw + w.heading,
        sin = Math.sin(angle),
        cos = Math.cos(angle)
      let total = 0
      for (const patch of w.patches) {
        const span = patch.offset * Math.cos(w.camber || 0)
        const px = x + cos * span,
          pz = z - sin * span
        const centre = patch.offset ? this.map.height(px, pz, road + 0.6) : road
        if (!Number.isFinite(centre)) return false
        let support = centre
        let lateralRise = 0,
          forwardRise = 0
        for (const side of [-1, 1]) {
          const fore = this.map.height(px + sin * 0.19 * side, pz + cos * 0.19 * side, road + 0.6)
          forwardRise += side * ((fore ?? centre) - centre)
          if (fore !== undefined)
            support = Math.max(support, fore - radius + Math.sqrt(radius * radius - 0.19 * 0.19))
          const edge = this.map.height(px + cos * 0.112 * side, pz - sin * 0.112 * side, road + 0.6)
          lateralRise += side * ((edge ?? centre) - centre)
          if (edge !== undefined) support = Math.max(support, edge - 0.009)
        }
        if (Math.abs(support - road) > 0.29) return false
        patch.nextBank = clamp(lateralRise / 0.224, -0.32, 0.32)
        patch.nextGrade = clamp(forwardRise / 0.38, -0.38, 0.38)
        // the tire touches uphill of the hub. correct the axle height here
        patch.nextRise = radius * (Math.hypot(1, patch.nextGrade, patch.nextBank) - 1)
        support = Math.max(support, centre + patch.nextRise)
        patch.next = support
        total += support
      }
      w.next = total / w.patches.length
    }
    for (const w of this.wheels) {
      w.ground = w.next
      for (const p of w.patches) {
        p.rise = p.nextRise
        p.height = p.next
        p.bank = p.nextBank
        p.grade = p.nextGrade
      }
    }
    return true
  }
  step(dt, input) {
    this.clock += dt
    this.impact = Math.max(0, this.impact - dt)
    const v = this.speed,
      u = Math.abs(v)
    this.pneumatics(dt, input.brake)
    const wasHeld = this.hold
    const thrust = drivetrain(this, dt, input)
    const [fl, fr, rl, rr] = this.wheels
    const grade = (fl.ground + fr.ground - rl.ground - rr.ground) / (2 * base)
    const bank = (fl.ground + rl.ground - fr.ground - rr.ground) / 3.96
    const brake = this.brake * 5.6 * clamp(this.pressure / 6, 0.2, 1)
    const drag =
      0.099 +
      u * u * 0.000224 +
      (1 - this.throttle) * (this.mode && this.engine ? 0.145 : 0) * Math.min(1, u / 4)
    // hold the brakes until the converter can pull us uphill in this gear
    if (
      wasHeld &&
      Math.abs(v) < 0.08 &&
      this.mode * grade > 0 &&
      this.mode * (thrust - gravity * grade) < 0
    )
      this.hold = true
    const retarding = drag + Math.max(brake, this.parking ? 4.7 : 0, this.hold ? 4.7 : 0)
    // allow for the body frame turning with the bus
    const steeringDrag = Math.max(
      0,
      ((this.frontForce * Math.sin(this.steer)) / mass - this.side * this.spin) * Math.sign(v),
    )
    const raw = v + dt * (thrust - gravity * grade)
    this.speed = approach(
      raw,
      0,
      dt *
        (steeringDrag +
          Math.min(retarding * this.contact, (0.82 * (fl.load + fr.load + rl.load + rr.load)) / mass)),
    )
    this.ax = damp(this.ax, (this.speed - v) / dt + gravity * grade, 24, dt)
    // full lock for parking, less at speed with the keys held down
    const cornerLimit = Math.atan2(base * (4.75 - 1.15 * this.brake), u * u)
    const limit = 0.69 / (1 + (0.69 / cornerLimit) ** 6) ** (1 / 6)
    const oldSteer = this.steer
    this.steer = approach(this.steer, (input.turn || 0) * limit, dt * (input.turn ? 0.46 : 0.68))
    for (const w of [fl, fr])
      w.angle = Math.atan2(base * Math.tan(this.steer), base - w.x * Math.tan(this.steer))
    // blend from Ackermann steering at a crawl to the bicycle model at speed
    const a = front - cg,
      b = cg - rear
    const yaw = (v * Math.tan(this.steer)) / base
    const mix = clamp((u - 1.5) / 3, 0, 1)
    // measure across the tire. swinging around the rear axle isn't slip
    const sin = Math.sin(this.steer),
      cos = Math.cos(this.steer)
    const frontSide = this.side + a * this.spin
    const frontSlip = Math.atan2(
      v * sin - frontSide * cos,
      Math.max(3, Math.abs(v * cos + frontSide * sin)),
    )
    const rearSlip = Math.atan2(b * this.spin - this.side, Math.max(3, u))
    // save enough grip for the brakes before solving the turn
    const frontNormal = fl.load + fr.load,
      rearNormal = rl.load + rr.load
    // don't count the hill or steering drag as braking twice
    const braking = Math.max(brake, this.parking ? 4.7 : 0) * mass
    const mu = 0.91
    // move brake force forward as the rear unloads or the back can step out
    const frontBias = clamp(frontNormal / Math.max(1, frontNormal + rearNormal) + 0.025, 0.34, 0.77)
    // save the requested forces for the debug arrows and grip plots
    this.driveForce = thrust * mass
    this.brakeForce = braking
    this.brakeBias = frontBias
    this.dragForce = drag * mass * Math.sign(v)
    this.steerLimit = limit
    this.frontSlip = frontSlip
    const frontMax = Math.sqrt(Math.max(0, (mu * frontNormal) ** 2 - (braking * frontBias) ** 2))
    const rearDemand = Math.abs(thrust) * mass + braking * (1 - frontBias)
    const rearMax = Math.sqrt(Math.max(0, (mu * rearNormal) ** 2 - rearDemand ** 2))
    // shorter relaxation length and stiffer rear twins let the front wash out first
    const response = Math.max(4, u) / 0.32
    const tire = (prev, slip, capacity, stiffness) => {
      const target = capacity * Math.tanh(stiffness * slip)
      return clamp(damp(prev, target, response, dt), -capacity, capacity)
    }
    this.frontForce = tire(this.frontForce, frontSlip, frontMax, 12)
    this.rearForce = tire(this.rearForce, rearSlip, rearMax, 16.5)
    const f = this.frontForce * cos,
      r = this.rearForce
    this.spin = (this.spin + (dt * (a * f - b * r)) / inertia) * mix + yaw * (1 - mix)
    this.side =
      (this.side + dt * ((f + r) / mass - v * this.spin - bank * gravity)) * mix + b * yaw * (1 - mix)
    this.ay = damp(this.ay, ((f + r) / mass) * mix + v * yaw * (1 - mix), 10, dt)
    this.slip = clamp((Math.max(Math.abs(frontSlip), Math.abs(rearSlip)) - 0.068) * 6 * mix, 0, 1)
    const old = [this.x, this.z, this.yaw]
    const lateral = this.side - cg * this.spin
    this.yaw += dt * this.spin
    const projected = this.speed * Math.sqrt(Math.max(0.5, 1 - grade * grade))
    this.x += dt * (Math.sin(this.yaw) * projected + Math.cos(this.yaw) * lateral)
    this.z += dt * (Math.cos(this.yaw) * projected - Math.sin(this.yaw) * lateral)
    const moved = Math.abs(this.speed) + Math.abs(lateral) > 0.00001
    const hit = this.map.contact
      ? this.map.contact(this)
      : this.map.blocked(this)
        ? { blocked: true }
        : null
    const blocked =
      moved && (!(this.map.enclosed?.(this) ?? enclosed(this)) || hit?.blocked || !this.probe())
    if (blocked) {
      ;[this.x, this.z, this.yaw] = old
      // back up to the last clear pose if settling pushed the body into something
      if (this.map.blocked(this)) {
        ;[this.x, this.z, this.yaw] = this.safe
        this.probe(true)
        makeAxles(this)
        this.lift = Math.max(0, this.lift)
        this.level = Math.max(2, this.level)
      }
      if (!this.impact) this.send('impact', Math.min(1, 0.16 + u / 11))
      this.ax = -Math.sign(v) * Math.min(10, u * 3)
      this.pitchRate -= Math.sign(v) * Math.min(0.22, u * 0.049)
      this.rollRate -= Math.sign(lateral) * Math.min(0.18, Math.abs(lateral) * 0.07)
      this.impact = 0.45
      this.frontForce = this.rearForce = this.speed = this.side = this.spin = 0
      this.hold = true
    } else if (moved) {
      this.travel += u * dt
      if (this.travel > 0.65) {
        this.safe = old
        this.travel = 0
      }
    }

    spinDriveline(this, dt)
    if (!moved && (oldSteer !== this.steer || this.bump > 0.001 || this.valve)) this.probe()
    suspension(this, dt)
    if (
      !Number.isFinite(this.y) ||
      this.y < -28 ||
      Math.abs(this.heave) > 15 ||
      Math.abs(this.roll) > 0.65 ||
      Math.abs(this.pitch) > 0.63
    )
      this.reset()
  }
}
