// MAN Lion's Intercity R60. Metres, kg, N, seconds. The source mesh has
// centimetre-like coordinates, a nonzero centreline and two separate decals.
export const front = 3.05,
  rear = -2.95,
  base = front - rear
export const halfTrack = [1.062, 0.939],
  twin = 0.33528
export const radius = 0.525,
  width = 0.295
export const dimensions = { length: 12.28, width: 2.55, height: 3.4 }
export const sprung = 13000,
  cg = front - base * (4 / 7.184)
export const gravity = 9.81
// Two axle beams with hubs, brake hardware and single/dual tire assemblies.
export const cornerMass = [490, 545]
export const mass = sprung + 2 * (cornerMass[0] + cornerMass[1])
export const tunes = {
  comfort: { hz: 0.88, damping: 0.224, bar: 12 },
  touring: { hz: 1.07, damping: 0.3, bar: 18 },
  firm: { hz: 1.35, damping: 0.37, bar: 24 },
}
