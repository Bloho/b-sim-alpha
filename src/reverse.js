import { SpotLight } from 'three'

// both tail lights share Object_67. only light the middle lens on each side
export function reverseLenses(glass, power) {
  const lens = glass.clone()
  lens.onBeforeCompile = (shader) => {
    shader.uniforms.reversePower = power
    shader.vertexShader =
      'varying vec3 lensPoint;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n lensPoint=position;',
      )
    shader.fragmentShader =
      'uniform float reversePower; varying vec3 lensPoint;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
      #include <emissivemap_fragment>
      vec2 lens=vec2(abs(lensPoint.x-.4)-111.5,-lensPoint.y-98.);
      float activeBand=smoothstep(90.,91.,-lensPoint.y)*(1.-smoothstep(104.,105.,-lensPoint.y));
      float wrap=1.-smoothstep(115.,121.,abs(lensPoint.x-.4));
      float reflector=exp(-.032*dot(lens,lens));
      float flutes=.91+.09*cos(lens.y*6.);
      totalEmissiveRadiance+=vec3(1.,.97,.91)*reversePower*activeBand*wrap*
        (.92+12.*reflector)*flutes;
      `,
      )
  }
  return lens
}

// leave both lamps on the body so reversing doesn't recompile the shader
export function reverseBeams(body) {
  return [-1, 1].map((side) => {
    const light = new SpotLight(0xfff7ea, 0, 7, 0.76, 0.8, 2)
    light.position.set(side * 1.15, 1.01, -6.25)
    light.target.position.set(side * 1.43, 0.02, -8.95)
    body.add(light, light.target)
    return light
  })
}

export function reverseLevel(s) {
  return s.mode === -1 && (s.engine || s.stall || s.crank > 0) ? 1 : 0
}
