import { cpSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
const source = process.argv[2]
if (!source || !existsSync(resolve(source, 'public/bus.glb')))
  throw new Error('Pass the v5 project folder to npm run assets -- /path/to/v5')
const paths = ['wheel.glb', 'public/bus.glb', 'public/track.glb', 'public/light.hdr']
for (const path of paths) cpSync(resolve(source, path), path, { recursive: true })
