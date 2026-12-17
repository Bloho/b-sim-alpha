import { Vector3 } from 'three'
export class Lighting {
  constructor(view) {
    this.view = view
    this.sunOffset = new Vector3(32, 31, 23)
    this.realistic = false
  }
  render() {
    const { renderer, scene, camera } = this.view
    renderer.render(scene, camera)
  }
}
