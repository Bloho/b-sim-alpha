import { createIcons, Settings, X } from 'lucide'
import { View } from './scene.js'
import { Rig } from './rig.js'
import { AudioRig } from './sound.js'
const el = (id) => document.getElementById(id)
createIcons({ icons: { Settings, X } })
const stage = 2
const lightingKey = stage === 4 ? 'bus-lighting-v4' : 'bus-lighting'
const disabled = new Set()
if (stage < 5) disabled.add('KeyG')
if (stage === 1) {
  for (const key of ['KeyI', 'KeyH', 'KeyM', 'KeyQ', 'KeyE', 'KeyV', 'BracketLeft', 'BracketRight'])
    disabled.add(key)
}
for (const [id, min] of Object.entries({
  height: 2,
  suspension: 2,
  volume: 2,
  realistic: 4,
  debug: 5,
})) {
  if (stage < min) el(id).closest('.row').style.display = 'none'
}
if (stage < 5) {
  document.title = 'v' + stage + ' · ' + 'Diesel and air suspension'
  document.querySelector('#controls h1').textContent = 'Settings · v' + stage
}
if (stage === 1)
  document.querySelector('details p').textContent =
    'Drag to orbit and scroll to zoom. Stop before reversing.'
const guide = [
  ['Throttle', 'W / ↑'],
  ['Air brake', 'S / ↓'],
  ['Steer', 'A / D'],
  ['Parking brake', 'Space'],
  ['Drive / Reverse', 'X'],
  ['Neutral / Drive', 'N'],
  ['Ignition', 'I', 2],
  ['Horn', 'H', 2],
  ['Automatic / Manual', 'M', 2],
  ['Shift down / up', 'Q / E', 2],
  ['Lower / Raise', '[ / ]', 2],
  ['Cycle camera', 'C'],
  ['Look around in Driver', 'Drag or J / L'],
  ['Face forward', 'K or double-click'],
  ['Debug mode', 'G', 5],
  ['Reset bus', 'R'],
  ['Mute', 'V', 2],
  ['Controls', '?'],
]
el('keylist').innerHTML = guide
  .filter(([, , min = 1]) => stage >= min)
  .map(([action, key]) => '<div>' + action + '<kbd>' + key + '</kbd></div>')
  .join('')

const audio = stage >= 2 ? new AudioRig() : null
const keys = new Set()
let bus,
  view,
  snap = true
const menu = el('controls')
function help() {
  if (menu.open) {
    menu.close()
    return
  }
  if (!bus) return
  keys.clear()
  el('height').selectedIndex = bus.level
  el('suspension').value = bus.tune
  el('cam').selectedIndex = view.mode
  el('debug').checked = view.debug
  if (audio) el('volume').value = audio.muted ? 0 : audio.volume * 100
  const gear =
    bus.mode < 0 ? 'Reverse' : !bus.mode ? 'Neutral' : (bus.manual ? 'Manual ' : 'Drive ') + bus.gear
  const engine = bus.engine ? Math.round(bus.rpm) + ' rpm' : bus.stall ? 'Stalled' : 'Engine off'
  el('readings').textContent = [
    gear,
    stage >= 2 && engine,
    stage >= 2 && bus.pressure.toFixed(1) + ' bar',
    bus.parking ? 'Parked' : '',
  ]
    .filter(Boolean)
    .join('   ·   ')
  menu.showModal()
}
function changeCamera(id) {
  if (view.mode !== id) view.centerHead(true)
  view.mode = id
  view.angle = 0
  view.elevation = 0.23
  snap = true
}
const actions = {
  KeyV: () => {
    audio.muted = !audio.muted
    if (!audio.volume) {
      audio.muted = false
      audio.volume = 0.75
    }
  },
  KeyG: () => (view.debug = !view.debug),
  KeyC: () => changeCamera((view.mode + 1) % 6),
  Escape: help,
  Slash: help,
  KeyR: () => {
    bus.reset()
    view.home()
    snap = true
  },
  KeyK: () => view.centerHead(),
  KeyI: () => bus.ignition(),
  Space: () => bus.park(),
  BracketLeft: () => bus.height(-1),
  BracketRight: () => bus.height(1),
  KeyX: () => bus.select(bus.mode === -1 ? 1 : -1),
  KeyN: () => bus.select(bus.mode === 0 ? 1 : 0),
  KeyM: () => (bus.manual = !bus.manual),
  KeyQ: () => bus.change(-1),
  KeyE: () => bus.change(1),
}
el('settings').onclick = help
el('resume').onclick = el('close').onclick = help
el('cam').onchange = (e) => changeCamera(e.target.selectedIndex)
el('height').onchange = (e) => bus.height(e.target.selectedIndex - bus.level)
el('suspension').onchange = (e) => (bus.tune = e.target.value)
el('debug').onchange = (e) => (view.debug = e.target.checked)
el('volume').oninput = (e) => {
  audio.volume = e.target.value / 100
  audio.muted = false
}
el('reset').onclick = () => {
  actions.KeyR()
  help()
}
menu.onclose = () => el('settings').blur()
const touches = new Map()
el('stage').onpointerdown = (e) => {
  if (e.pointerType !== 'touch' || view?.lookPointer === e.pointerId) return
  const key = e.clientX < innerWidth * 0.5 ? 'turn' : e.clientY > innerHeight * 0.68 ? 'KeyS' : 'KeyW'
  touches.set(e.pointerId, { key, x: e.clientX })
  if (key !== 'turn') keys.add(key)
}
el('stage').onpointermove = (e) => {
  const touch = touches.get(e.pointerId)
  if (touch?.key !== 'turn') return
  keys.delete('KeyA')
  keys.delete('KeyD')
  if (Math.abs(e.clientX - touch.x) > 12) keys.add(e.clientX < touch.x ? 'KeyA' : 'KeyD')
}
el('stage').onlostpointercapture = (e) => {
  const t = touches.get(e.pointerId)
  if (t) {
    keys.delete(t.key)
    if (t.key === 'turn') {
      keys.delete('KeyA')
      keys.delete('KeyD')
    }
    touches.delete(e.pointerId)
  }
}
window.addEventListener('pointerdown', () => audio?.start(), { passive: true })
window.addEventListener('keydown', (e) => {
  if (!bus || e.ctrlKey || e.altKey || e.metaKey) return
  audio?.start()
  if (el('controls').open) {
    if (['Escape', 'Slash'].includes(e.code) && !e.repeat) {
      e.preventDefault()
      help()
    }
    return
  }
  if (e.code === 'Escape' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
  if (disabled.has(e.code)) return
  if (!e.repeat) actions[e.code]?.()
  keys.add(e.code)
})
window.addEventListener('keyup', (e) => keys.delete(e.code))
window.addEventListener('blur', () => keys.clear())
document.addEventListener('visibilitychange', () => audio?.visibility(document.hidden))

let previous = 0,
  acc = 0,
  frames = 0,
  sampleStart = 0
function frame(now) {
  const dt = Math.min(0.1, (now - previous) / 1000)
  previous = now
  if (!menu.open && !document.hidden) {
    acc += dt
    const input = {
      gas: keys.has('KeyW') || keys.has('ArrowUp'),
      brake: keys.has('KeyS') || keys.has('ArrowDown'),
      turn:
        Number(keys.has('KeyA') || keys.has('ArrowLeft')) -
        Number(keys.has('KeyD') || keys.has('ArrowRight')),
    }
    while (acc >= 1 / 120) {
      bus.step(1 / 120, input)
      acc -= 1 / 120
    }
    if (view.mode === 1)
      view.turnHead((Number(keys.has('KeyJ')) - Number(keys.has('KeyL'))) * dt * 2.15, 0)
    view.draw(bus, dt, snap)
    snap = false
    const speed = Math.round(Math.abs(bus.speed) * 3.6) + ' km/h'
    if (el('speed').textContent !== speed) el('speed').textContent = speed
    if (!sampleStart) sampleStart = now
    else frames++
    if (now - sampleStart >= 500) {
      const ms = (now - sampleStart) / frames
      el('performance').textContent = Math.round(1000 / ms) + ' FPS   ·   ' + ms.toFixed(1) + ' ms'
      sampleStart = now
      frames = 0
    }
  } else {
    sampleStart = 0
    frames = 0
  }
  audio?.update(bus, keys.has('KeyH'), view.mode === 1, menu.open)
  requestAnimationFrame(frame)
}
async function init() {
  view = new View()
  bus = new Rig(
    await view.load((n) => (el('loading').textContent = 'Loading ' + Math.floor(n) + '%')),
    (type, v) => audio?.event(type, v),
  )
  // Compile the cabin and mirror programs before driving. Otherwise
  // entering the cockpit for the first time interrupts the physics clock.
  view.draw(bus, 0, true)
  view.mode = 1
  view.draw(bus, 0, true)
  view.mode = 0
  view.draw(bus, 0, true)
  el('loading').remove()
  requestAnimationFrame(frame)
}
init().catch((error) => {
  console.error(error)
  el('loading').textContent = error.message
})
