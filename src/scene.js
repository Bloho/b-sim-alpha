import * as T from 'three'
import { hubPosition } from './suspension.js'
import wheelURL from '../wheel.glb?url'
import { Lighting } from './lighting.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Terrain, SCALE, perimeter, poseMatrix } from './track.js'
import { reverseLenses, reverseBeams, reverseLevel } from './reverse.js'
import { separateWheel, steer } from './steering.js'
import { radius } from './spec.js'
import { wheelSets, flexTire } from './wheels.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'

const vec = (...v) => new T.Vector3(...v)
const up = vec(0, 1, 0)
function spanBeam(mesh, a, b) {
  const axis = vec().subVectors(b, a)
  mesh.position.lerpVectors(a, b, 0.5)
  mesh.scale.y = axis.length()
  mesh.quaternion.setFromUnitVectors(up, axis.normalize())
}
export class View {
  constructor() {
    this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFShadowMap
    document.querySelector('#stage').append(this.renderer.domElement)
    this.scene = new T.Scene()
    this.camera = new T.PerspectiveCamera(46, 1, 0.045, 900)
    this.mode = 0
    this.home()
    this.renderer.toneMapping = T.NeutralToneMapping
    this.renderer.toneMappingExposure = 1.03
    this.resize()
    window.addEventListener('resize', () => this.resize())
    const canvas = this.renderer.domElement
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId)
      const touch = e.pointerType === 'touch'
      if (this.mode === 1 && (!touch || e.clientY < innerHeight * 0.3)) {
        this.lookPointer = e.pointerId
        this.drag = [e.clientX, e.clientY]
      } else if (!touch && this.mode === 0) this.drag = [e.clientX, e.clientY]
    }
    canvas.onpointermove = (e) => {
      if (!this.drag) return
      const dx = e.clientX - this.drag[0],
        dy = e.clientY - this.drag[1]
      if (this.mode === 1) {
        if (e.pointerId !== this.lookPointer) return
        this.turnHead(-dx * 0.005, -dy * 0.004)
      } else if (this.mode === 0) {
        this.lastOrbit = performance.now()
        this.angle -= dx * 0.006
        this.elevation = T.MathUtils.clamp(this.elevation + dy * 0.005, -0.05, 1.42)
      }
      this.drag = [e.clientX, e.clientY]
    }
    canvas.onlostpointercapture = (e) => {
      if (this.lookPointer != null && e.pointerId !== this.lookPointer) return
      this.drag = null
      this.lookPointer = null
    }
    canvas.ondblclick = () => {
      if (this.mode === 1) this.centerHead()
    }
    canvas.onwheel = (e) => {
      this.distance = T.MathUtils.clamp(this.distance + e.deltaY * 0.009, 7.5, 32)
    }
  }
  turnHead(yaw, pitch) {
    this.aimYaw = T.MathUtils.clamp(this.aimYaw + yaw, -2, 2)
    this.aimPitch = T.MathUtils.clamp(this.aimPitch + pitch, -0.93, 0.74)
  }
  centerHead(instant = false) {
    this.aimYaw = this.aimPitch = 0
    if (instant) {
      this.headYaw = this.headPitch = 0
      this.drag = this.lookPointer = null
    }
  }
  home() {
    this.centerHead(true)
    this.distance = 19.8
    this.angle = -0.71
    this.elevation = 0.158
    this.followY = undefined
    this.lastOrbit = 0
  }
  resize() {
    const high = this.lighting?.realistic
    const ratio = high
      ? this.lighting.scale * Math.min(devicePixelRatio, 2)
      : Math.min(devicePixelRatio, 1.6)
    const budget = high ? 8400000 : 3200000
    this.renderer.setPixelRatio(
      Math.min(
        ratio,
        Math.sqrt(budget / (innerWidth * innerHeight)),
        this.renderer.capabilities.maxTextureSize / Math.max(innerWidth, innerHeight),
      ),
    )
    this.renderer.setSize(innerWidth, innerHeight)
    this.camera.aspect = innerWidth / innerHeight
    this.camera.updateProjectionMatrix()
  }
  async load(progress) {
    const loader = new GLTFLoader()
    const loaded = [0, 0, 0, 0]
    const watch = (i) => (e) => {
      loaded[i] = e.loaded / (e.total || 1e8)
      progress(Math.min(88, loaded.reduce((a, b) => a + b) * 22))
    }
    const [ground, body, tire, sky] = await Promise.all([
      ...['./track.glb', './bus.glb', wheelURL].map((url, i) =>
        loader.loadAsync(url, watch(i)).then((g) => g.scene),
      ),
      new HDRLoader()
        .setDataType(T.FloatType)
        .loadAsync('./light.hdr')
        .then((t) => {
          loaded[3] = 1
          return t
        }),
    ])
    const world = this.scene
    sky.mapping = T.EquirectangularReflectionMapping
    // Kloofendal HDR sun centroid at (1228,296) on a 2048x1024 map.
    // Separate the solar disc from skylight so it casts one coherent shadow.
    const data = sky.image.data
    for (let i = 0; i < data.length; i += 4) {
      const scale = Math.min(1, 5 / Math.max(data[i], data[i + 1], data[i + 2]))
      for (let c = 0; c < 3; c++) data[i + c] *= scale
    }
    world.background = world.environment = sky
    world.backgroundIntensity = 1.28
    world.environmentIntensity = 1.06
    world.add(new T.HemisphereLight(0xdceaff, 0xbdac9a, 0.27))
    world.fog = new T.FogExp2(0xb6cbd6, 0.00285)
    const sun = (this.sun = new T.DirectionalLight(0xffefd9, 3.16))
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.radius = 3
    sun.shadow.normalBias = 0.012
    sun.shadow.bias = -0.00023
    Object.assign(sun.shadow.camera, { near: 1, far: 90, left: -13, right: 13, top: 13, bottom: -13 })
    sun.shadow.camera.updateProjectionMatrix()
    world.add(sun, sun.target)
    ground.scale.setScalar(SCALE)
    ground.position.set(4 * SCALE, 4 * SCALE, -8 * SCALE)
    ground.updateMatrixWorld(true)
    const geos = []
    this.footprint = { value: new T.Vector4() }
    this.tirePatches = { value: Array.from({ length: 6 }, () => new T.Vector4()) }
    ground.traverse((o) => {
      if (!o.isMesh) return
      o.geometry.applyMatrix4(o.matrixWorld)
      geos.push(o.geometry)
      const map = o.material.map
      map.anisotropy = 8
      const m = (o.material = new T.MeshStandardMaterial({ map, roughness: 0.94, side: T.DoubleSide }))
      m.onBeforeCompile = (shader) => {
        shader.vertexShader =
          'varying vec3 vTrack;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\nvTrack=position;',
          )
        shader.uniforms.footprint = this.footprint
        shader.uniforms.patches = this.tirePatches
        shader.fragmentShader =
          'uniform vec4 footprint; uniform vec4 patches[6]; varying vec3 vTrack;\n' +
          shader.fragmentShader.replace(
            '#include <map_fragment>',
            `
          #include <map_fragment>
          vec2 noiseUV = floor(vTrack.xz*88.);
          vec3 seed=fract(noiseUV.xyx*vec3(.1031,.1030,.0973));
          seed+=dot(seed,seed.yzx+33.33);
          float grain=fract((seed.x+seed.y)*seed.z);
          vec2 rel=vTrack.xz-footprint.xy;
          vec2 local=mat2(footprint.z,footprint.w,-footprint.w,footprint.z)*rel;
          float edge=length(max(abs(local)-vec2(.63,5.29),0.));
          float occlusion=.73*exp(-1.4*edge*edge);
          for(int i=0;i<6;i++){
            vec3 diff=vTrack-patches[i].xyz;
            occlusion+=patches[i].w*exp(-18.*dot(diff,diff));
          }
          diffuseColor.rgb*=max(.023,1.-occlusion);
          diffuseColor.rgb*=.73+(.27*grain-.135)*(1.-smoothstep(6.,24.,length(vTrack-cameraPosition)));
        `,
          )
      }
      const tile = new T.Mesh(o.geometry, m)
      tile.castShadow = tile.receiveShadow = true
      world.add(tile)
    })
    this.map = new Terrain(geos)
    this.markEnds()
    this.mirrorTargets = [new T.WebGLRenderTarget(256, 512), new T.WebGLRenderTarget(256, 512)]
    this.rearView = new T.PerspectiveCamera(56, 0.5, 0.08, 450)
    this.mirrorGlass = this.mirrorTargets.map(
      (target) =>
        new T.MeshBasicMaterial({
          map: target.texture,
          side: T.DoubleSide,
          toneMapped: false,
        }),
    )
    this.lastMirror = -1
    this.body = new T.Group()
    world.add(this.body)
    const sx = 2.55 / 243.337,
      sy = 3.4 / 330.618,
      sz = 6 / 594
    body.scale.set(sx / 0.024250701, sy / 0.024250701, sz / 0.024250701)
    body.position.set(-0.004, 0, -1.871794343 * body.scale.z)
    this.body.add(body)
    this.reversePower = { value: 0 }
    this.reverseLights = reverseBeams(this.body)
    this.steering = []
    const materials = new Map()
    body.traverse((o) => {
      if (!o.isMesh) return
      const name = o.material.name
      // small corrections beyond the arches put the two bumper faces
      // at 6.00 and -6.28 m while preserving the exact six metre wheelbase.
      if (!o.material.map) {
        const p = o.geometry.attributes.position
        for (let i = 0; i < p.count; i++) {
          const z = -p.getZ(i) * sz
          const dz =
            (Math.max(0, z - 3.65) * (6 - 591.595 * sz)) / (591.595 * sz - 3.65) -
            (Math.max(0, -z - 3.65) * (6.28 - 618.539 * sz)) / (618.539 * sz - 3.65)
          p.setZ(i, -(z + dz) / sz)
        }
        p.needsUpdate = true
        o.geometry.computeBoundingSphere()
      }
      o.castShadow = !o.material.map && !name.endsWith('glass')
      o.receiveShadow = true
      if (!materials.has(name)) {
        let m = new T.MeshStandardMaterial({
          color: o.material.color,
          map: o.material.map,
          roughness: 0.65,
          side: T.DoubleSide,
        })
        if (name === 'carpaint')
          m = new T.MeshPhysicalMaterial({
            roughness: 0.315,
            metalness: 0.35,
            clearcoat: 1,
            clearcoatRoughness: 0.095,
            color: 0x376f95,
            side: T.DoubleSide,
          })
        if (name === 'black') m.color.set(0x15171b)
        if (name === 'mattemetal') m.color.set(0x34383c)
        if (name === 'chrome' || name === 'mirror')
          Object.assign(m, { roughness: 0.12, metalness: 0.94, color: new T.Color(0xc4cace) })
        if (name.endsWith('glass')) m = o.material.clone()
        if (o.material.map) {
          m.transparent = true
          m.alphaTest = 0.12
          m.polygonOffset = true
          m.polygonOffsetFactor = -2
        }
        materials.set(name, m)
      }
      o.material = materials.get(name)
      if (name === 'clearglass' && o.userData.name === 'Object_67.001') {
        o.material = reverseLenses(o.material, this.reversePower)
        this.reverseLens = o.material
      }
      if (name === 'carpaint') {
        // Ambient occlusion rises near the sill and inside both wheel arches.
        const p = o.geometry.attributes.position
        const rgb = new T.BufferAttribute(new Float32Array(p.count * 3), 3)
        for (let i = 0; i < p.count; i++) {
          const h = -p.getY(i) * sy,
            z = -p.getZ(i) * sz
          const arch = Math.hypot(Math.min(Math.abs(z - 3.05), Math.abs(z + 2.95)), h - 0.5)
          const ao =
            1 -
            0.22 * Math.exp(-Math.max(0, h - 0.29) * 2.5) -
            0.24 * Math.exp(-Math.max(0, arch - 0.55) * 13)
          rgb.setXYZ(i, ao, ao, ao)
        }
        o.geometry.setAttribute('color', rgb)
        o.material.vertexColors = true
      }
      if (name === 'mirror') {
        this.mirror = o
        this.reflective = o.material
        // both the mirror faces share one mesh and keep separate UVs and render
        // targets so turning right reveals the passenger-side rear view
        const g = o.geometry,
          p = g.attributes.position
        const uv = new T.BufferAttribute(new Float32Array(2 * p.count), 2)
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i),
            y = -p.getY(i)
          if (x > 0) uv.setXY(i, (x - 125.9) / 18.25, (y - 196.87) / 37)
          else uv.setXY(i, (x + 143.69) / 17.94, (y - 193) / 37)
        }
        g.setAttribute('uv', uv)
        const groups = [[], []],
          ids = g.index.array
        for (let i = 0; i < ids.length; i += 3)
          groups[p.getX(ids[i]) > 0 ? 0 : 1].push(ids[i], ids[i + 1], ids[i + 2])
        g.setIndex(groups[0].concat(groups[1]))
        g.clearGroups()
        g.addGroup(0, groups[0].length, 0)
        g.addGroup(groups[0].length, groups[1].length, 1)
      }
      if (/Object_(103|134|22|24|61|82)\.001$/.test(o.userData.name)) {
        const parts = []
        separateWheel(o, parts)
        for (const piece of parts) this.steering.push({ parent: o.parent, piece })
      }
    })
    this.steering = this.steering.map(({ parent, piece }) => {
      parent.add(piece)
      return piece
    })
    this.lights = materials.get('redglass')
    this.wheelSets = wheelSets(tire, world)
    this.beams = new T.Group()
    world.add(this.beams)
    const steel = new T.MeshStandardMaterial({ color: 0x222427, roughness: 0.65, metalness: 0.55 })
    for (let i = 0; i < 2; i++) {
      const beam = new T.Mesh(new T.CylinderGeometry(0.082, 0.082, 1, 16), steel)
      beam.castShadow = beam.receiveShadow = true
      this.beams.add(beam)
    }
    this.reflectors = ['windowglass', 'carpaint', 'chrome', 'mirror', 'clearglass'].map((name) =>
      materials.get(name),
    )
    const wheel = this.wheelSets[0].children[0]
    this.reflectors.push(wheel.tread.material, wheel.hub.children[0].material)
    if (this.reverseLens) this.reflectors.push(this.reverseLens)
    this.reflection = new T.WebGLCubeRenderTarget(256, { type: T.HalfFloatType })
    this.probe = new T.CubeCamera(0.25, 650, this.reflection)
    this.probe.position.y = -200
    this.lighting = new Lighting(this)
    this.renderer.transmissionResolutionScale = 0.65
    progress(95)
    return this.map
  }
  markEnds() {
    // red-and-white boards just outside the two cut roads
    for (const [i, lo, hi] of [
      [8, 0.69, 1],
      [9, 0, 0.17],
      [9, 0.52, 1],
    ]) {
      const [x, z] = perimeter[i],
        [a, b] = perimeter[i + 1]
      const count = Math.ceil((Math.hypot(x - a, z - b) * (hi - lo)) / 0.9)
      const len = (Math.hypot(x - a, z - b) * (hi - lo)) / count
      for (let j = 0; j < count; j++) {
        const t = lo + ((j + 0.5) * (hi - lo)) / count
        const u = x + (a - x) * t,
          v = z + (b - z) * t,
          h = this.map.height(u, v)
        if (h === undefined) continue
        const board = new T.Mesh(
          new T.BoxGeometry(len + 0.02, 0.83, 0.32),
          new T.MeshLambertMaterial({ color: j % 2 ? 0xe6e8e9 : 0xc52614 }),
        )
        board.position.set(u, h + 0.38, v)
        board.rotation.y = Math.atan2(z - b, a - x)
        board.receiveShadow = true
        this.scene.add(board)
      }
    }
  }
  draw(s, dt, snap = false) {
    this.body.matrixAutoUpdate = false
    this.body.matrix.copy(poseMatrix(s))
    this.body.matrixWorldNeedsUpdate = true
    const inspect = this.mode === 4 ? 1 : this.mode === 5 ? 3 : -1
    this.lights.emissive.setRGB(s.brake > 0.06 || s.parking ? 1.2 : 0, 0, 0)
    this.reversePower.value = reverseLevel(s)
    for (const light of this.reverseLights) light.intensity = 12 * this.reversePower.value
    const cabin = this.mode === 1
    steer(this.steering, s.steer)
    this.footprint.value.set(s.x, s.z, Math.cos(s.yaw), Math.sin(s.yaw))
    const centre = vec(s.x, s.y, s.z)
    this.sun.position.copy(centre).add(this.lighting.sunOffset)
    this.sun.target.position.copy(centre)
    // Sample the actual scenery for paint and window reflections. The sky
    // still illuminates the track, so we don't feed the capture into itself.
    if (
      this.probe.position.distanceToSquared(centre) > (this.lighting.realistic ? 22 : 48) ** 2 &&
      (!cabin || snap)
    ) {
      this.probe.position.copy(centre).y += 2.2
      this.body.visible = this.beams.visible = false
      this.wheelSets.forEach((w) => (w.visible = false))
      this.renderer.shadowMap.autoUpdate = false
      this.renderer.shadowMap.needsUpdate = true
      this.probe.update(this.renderer, this.scene)
      this.renderer.shadowMap.autoUpdate = true
      for (const material of this.reflectors) {
        if (!material.envMap) {
          material.envMap = this.reflection.texture
          material.needsUpdate = true
        }
      }
      this.body.visible = this.beams.visible = true
      this.wheelSets.forEach((w) => (w.visible = true))
    }
    let contact = 0
    this.wheelSets.forEach((w, i) => {
      const a = s.wheels[i]
      hubPosition(s, a, w.position)
      w.rotation.set(0, s.yaw + a.heading, a.camber, 'YZX')
      w.children.forEach((assembly, j) => {
        const patch = a.patches[j]
        const lateral = patch.offset * Math.cos(a.camber) + a.flex + radius * Math.sin(a.camber)
        const forward = (radius * patch.grade) / Math.hypot(1, patch.grade)
        const heading = s.yaw + a.heading
        this.tirePatches.value[contact++].set(
          w.position.x + lateral * Math.cos(heading) + forward * Math.sin(heading),
          patch.height - patch.rise + forward * patch.grade,
          w.position.z - lateral * Math.sin(heading) + forward * Math.cos(heading),
          Math.min(1.16, patch.compression * 80),
        )
        flexTire(assembly, a, patch)
      })
    })
    s.axles.forEach((a, i) => {
      const left = this.wheelSets[2 * i].position,
        right = this.wheelSets[2 * i + 1].position
      spanBeam(this.beams.children[i], left, right)
    })
    const camera = this.camera
    camera.fov = cabin ? 76 : this.mode === 2 ? 53 : this.mode === 3 ? 46 : 35
    camera.updateProjectionMatrix()
    if (inspect >= 0) {
      const station = this.wheelSets[inspect]
      const focus = station.position.clone()
      const eye = focus.clone().add(
        vec(-1.74, 0.17, -0.91)
          .multiplyScalar(Math.max(1, 0.95 / camera.aspect))
          .applyAxisAngle(up, s.yaw),
      )
      camera.up.copy(up)
      camera.position.copy(eye)
      camera.fov = 42
      camera.updateProjectionMatrix()
      camera.lookAt(focus)
    } else if (cabin) {
      // Small residual vibration at the seat, with a damped fore-aft head displacement.
      const idle = s.engine
        ? 0.0016 * Math.sin(2 * Math.PI * s.clock * 31) * Math.max(0, 1 - Math.abs(s.rpm - 620) / 430)
        : 0
      const local = vec(0.735 - s.ay * 0.006, 1.99 + idle, 4.7 - s.ax * 0.009)
      this.headYaw = T.MathUtils.damp(this.headYaw, this.aimYaw, 22, dt)
      this.headPitch = T.MathUtils.damp(this.headPitch, this.aimPitch, 22, dt)
      const yaw = this.headYaw,
        pitch = this.headPitch - 0.066
      // Rotate about the neck with a small eye offset. The side mirrors
      // remain attached to the bus when the driver looks around.
      local.x += 0.085 * Math.sin(yaw)
      local.z += 0.085 * (Math.cos(yaw) - 1)
      const look = local
        .clone()
        .add(vec(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)))
      camera.position.copy(local.applyMatrix4(this.body.matrix))
      camera.up.set(0, 1, 0).transformDirection(this.body.matrix)
      camera.lookAt(look.applyMatrix4(this.body.matrix))
    } else {
      camera.up.copy(up)
      if (
        !this.drag &&
        performance.now() - this.lastOrbit > 3000 &&
        Math.abs(s.speed) > 1.2 &&
        this.mode === 0
      )
        this.angle *= Math.exp(-dt * 1.6)
      const a = s.yaw + this.angle
      const span = 6.3 * Math.abs(Math.sin(this.angle)) + 1.57 * Math.abs(Math.cos(this.angle))
      const depth = 6.3 * Math.abs(Math.cos(this.angle)) + 1.57 * Math.abs(Math.sin(this.angle))
      const verticalSpan = 2.02 * Math.cos(this.elevation) + depth * Math.abs(Math.sin(this.elevation))
      const nearDepth = depth * Math.cos(this.elevation) + 2.02 * Math.abs(Math.sin(this.elevation))
      const distance = Math.max(
        this.distance,
        span / (camera.aspect * 0.274) + nearDepth,
        verticalSpan / 0.28 + nearDepth,
      )
      const p = centre.clone().add(vec(0, 1.5 + s.lift, 0))
      if (this.mode === 0) {
        const road = s.wheels.reduce((n, w) => n + w.ground / 4, 0)
        this.followY =
          snap || this.followY === undefined ? road : T.MathUtils.damp(this.followY, road, 7, dt)
        p.y = this.followY + 1.5 + 0.4 * s.lift
      }
      const horizontal = distance * Math.cos(this.elevation)
      const offset = vec(
        -Math.sin(a) * horizontal,
        distance * Math.sin(this.elevation),
        -Math.cos(a) * horizontal,
      )
      if (this.mode === 2) {
        offset.set(2.6, 0.25, -5.5).applyAxisAngle(up, s.yaw)
        p.add(vec(1, -0.6, -2.25).applyAxisAngle(up, s.yaw))
      } else if (this.mode === 3) offset.set(0, Math.max(32, distance * 2), -0.01)
      else {
        const grade =
          (s.wheels[0].ground + s.wheels[1].ground - s.wheels[2].ground - s.wheels[3].ground) / 12
        offset.y -= grade * distance * 0.62 * Math.cos(this.angle)
      }
      const dest = p.clone().add(offset)
      dest.y = Math.max(dest.y, (this.map.height(dest.x, dest.z) ?? -30) + 0.82)
      if (this.mode === 0) {
        // Raise the orbit over scanned obstructions instead of cutting the bus off.
        for (let i = 2; i < 10; i++) {
          const t = i / 10
          const h = this.map.height(p.x + (dest.x - p.x) * t, p.z + (dest.z - p.z) * t)
          if (h != null) dest.y = Math.max(dest.y, p.y + (h + 0.48 - p.y) / t)
        }
      }
      camera.position.lerp(dest, snap || this.drag || this.mode !== 0 ? 1 : 1 - Math.exp(-dt * 10))
      camera.lookAt(p)
    }
    if (this.mirror) {
      if (cabin && (snap || s.clock - this.lastMirror >= 1 / 24 || s.clock < this.lastMirror)) {
        const rear = this.rearView
        rear.up.copy(camera.up)
        this.mirror.visible = false
        this.renderer.shadowMap.autoUpdate = false
        for (let i = 0; i < 2; i++) {
          const side = i === 0 ? 1 : -1
          const bearing = i === 0 ? 0.83 : -1
          const halfFov = Math.atan(camera.aspect * Math.tan(T.MathUtils.degToRad(camera.fov / 2)))
          if (!snap && Math.abs(this.headYaw - bearing) > halfFov + 0.29) continue
          rear.position
            .set(side * 1.43, i === 0 ? 2.22 : 2.18, i === 0 ? 5.3 : 6.1)
            .applyMatrix4(this.body.matrix)
          rear.lookAt(vec(side * 2.55, 0.79, -3).applyMatrix4(this.body.matrix))
          this.renderer.setRenderTarget(this.mirrorTargets[i])
          this.renderer.render(this.scene, rear)
        }
        this.renderer.shadowMap.autoUpdate = true
        this.renderer.setRenderTarget(null)
        this.mirror.visible = true
        this.lastMirror = s.clock
      }
      this.mirror.material = cabin ? this.mirrorGlass : this.reflective
    }
    this.lighting.render()
  }
}
