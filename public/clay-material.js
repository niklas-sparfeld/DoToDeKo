import { Data3DTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from './vendor/three.module.min.js'
import { unit } from './voxels.js'

// A single seamless volume for all clay programs. Mipmaps filter the fine
// pores when a surface recedes or turns edge-on. Never use the game's RNG.
let grain
function clayGrain() {
  if (grain) return grain
  const side = 32
  const noise = new Uint8Array(side ** 3)
  let seed = 173
  for (let i = 0; i < noise.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    noise[i] = seed >>> 24
  }
  // Store periodic central differences beside the pigment. Interpolate
  // slopes in material space instead of differencing adjacent screen pixels.
  const bytes = new Uint8Array(noise.length * 4)
  for (let i = 0; i < noise.length; i++) {
    bytes[i * 4] = noise[i]
    let stride = 1
    for (let axis = 1; axis <= 3; axis++, stride *= side) {
      const coord = Math.floor(i / stride) % side
      const next = i + (coord === side - 1 ? 1 - side : 1) * stride
      const prev = i + (coord === 0 ? side - 1 : -1) * stride
      bytes[i * 4 + axis] = Math.round((255 + noise[next] - noise[prev]) / 2)
    }
  }
  grain = new Data3DTexture(bytes, side, side, side)
  grain.wrapS = grain.wrapT = grain.wrapR = RepeatWrapping
  grain.magFilter = LinearFilter
  grain.minFilter = LinearMipmapLinearFilter
  grain.generateMipmaps = true
  grain.needsUpdate = true
  return grain
}

const surface = /* glsl */ `
varying vec3 vClaySurface;
uniform highp sampler3D clayGrain;

vec3 clayHash(vec3 cell) {
  vec3 p = fract(cell * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

// A few worn arcs in the pigment, without a dent around each print.
// Filter by the continuous coordinates before wrapping into stamp cells.
float clayPrint(vec3 p) {
  vec3 cell = p * 0.29;
  float fade = 1.0 - smoothstep(0.009, 0.025, length(fwidth(cell)));
  vec3 seed = clayHash(floor(cell) + 1.0);
  vec3 q = fract(cell) - 0.5;
  vec3 axis = normalize(seed - 0.5 + vec3(0.001));
  float along = dot(q, axis);
  float mask = 1.0 - smoothstep(0.01, 0.19, dot(q, q) + along * along);
  float arc = length(q + axis * 0.37) + 0.24 * along * along;
  return sin(arc * 107.0) * mask * fade * smoothstep(0.45, 0.85, seed.z);
}

float clayFinish(out vec3 slope) {
  vec3 p = vClaySurface;
  mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
  p.xz = turn * p.xz;
  vec4 fold = texture(clayGrain, p * 0.041) - 0.5;
  vec4 grain = texture(clayGrain, p.zxy * 0.58) - 0.5;
  float tint = 0.17 * fold.r + 0.245 * grain.r;
  slope = 0.43 * fold.gba + 0.28 * grain.bag;
#ifndef CLAY_SIMPLE
  vec4 drag = texture(clayGrain, p * vec3(0.037, 0.13, 0.17)) - 0.5;
  tint += 0.10 * drag.r + 0.022 * clayPrint(p + 0.065 * fold.r);
  slope += vec3(0.05, 0.18, 0.23) * drag.gba;
#endif
  slope.xz = slope.xz * turn;
  return tint;
}
`

// Clone the existing programs so fog, vertex tint, ruin stipple, blending and
// shadow support keep their normal Three.js paths.
export function clayMaterial(base, { world, canopy, turf, simple, origin, mistColor }) {
  const material = base.clone()
  const lit = base.isMeshLambertMaterial
  material.defines = { ...material.defines }
  if (simple) material.defines.CLAY_SIMPLE = 1
  if (turf) material.defines.CLAY_TURF = 1
  if (canopy) material.defines.CLAY_CANOPY = 1
  material.customProgramCacheKey = () => 'clay'
  material.onBeforeCompile = shader => {
    shader.uniforms.clayGrain = { value: clayGrain() }
    shader.uniforms.clayOrigin = origin
    shader.uniforms.clayWorld = { value: world }
    shader.uniforms.clayMist = { value: mistColor }
    shader.vertexShader = `
      varying vec3 vClaySurface;
      uniform float clayOrigin;
      uniform bool clayWorld;
      #ifdef CLAY_TURF
        attribute vec3 claySlope;
      #endif
      #ifdef CLAY_CANOPY
        attribute float clayCorner;
        varying vec3 vClayBend;
      #endif
      ${shader.vertexShader}
    `.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec3 clayPosition = clayWorld
        ? (modelMatrix * vec4(position, 1.0)).xyz - vec3(clayOrigin, 0.0, 0.0)
        : position;
      // Keep small hand-shaped variations attached to each moving part.
      // Packed ground and all shared boundaries keep their exact positions.
      if (!clayWorld) transformed += 0.006 * sin(position.yzx * 11.0 + position.zxy * 7.0);
      vClaySurface = clayPosition * ${(unit / 10).toFixed(1)};
      #ifdef CLAY_CANOPY
        float corner = max(0.0, clayCorner - 1.0);
        vec3 signVector = mod(floor(corner / vec3(1.0, 2.0, 4.0)), 2.0) * 2.0 - 1.0;
        vClayBend = step(0.5, clayCorner) * (1.0 - step(8.5, clayCorner)) * (signVector - normal * dot(normal, signVector));
      #endif
    `)
    if (turf) shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `
      #include <beginnormal_vertex>
      if (claySlope.y > 0.0) objectNormal = normalize(claySlope);
    `)
    shader.fragmentShader = `
      ${surface}
      uniform vec3 clayMist;
      uniform mat3 normalMatrix;
      #ifdef CLAY_CANOPY
        varying vec3 vClayBend;
      #endif
      ${shader.fragmentShader}
    `
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        vec3 claySlope;
        float clayTint = clayFinish(claySlope);
        float clayLuma = dot(diffuseColor.rgb, vec3(0.28, 0.59, 0.13));
        float clayChroma = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b) -
          min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b);
        float clayMix = mix(0.24, 0.12, smoothstep(0.1, 0.55, clayChroma));
        vec3 clayPigment = mix(diffuseColor.rgb, vec3(clayLuma), clayMix);
        clayPigment = mix(clayPigment, vec3(0.98, 0.79, 0.59), 0.035);
        clayPigment *= max(vec3(0.35), 1.0 + clayTint * vec3(1.05, 0.94, 0.80));
        ${lit ? 'diffuseColor.rgb = clayPigment;' : `
          #ifdef CLAY_CANOPY
            clayPigment *= 1.0 + dot(vClayBend, vec3(-0.035, 0.07, 0.047));
          #endif
          float mistFade = smoothstep(0.0, 0.075, length(diffuseColor.rgb - clayMist));
          diffuseColor.rgb = mix(diffuseColor.rgb, clayPigment, mistFade);
        `}
      `)
    if (lit) shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        vec3 bend = normalMatrix * claySlope;
        bend /= max(length(normalMatrix[1]), 0.0001);
        normal = normalize(normal - (bend - normal * dot(bend, normal)));
        #ifdef CLAY_CANOPY
          normal = normalize(normal + mat3(viewMatrix) * vClayBend * 0.25);
        #endif
      `)
      .replace('#include <opaque_fragment>', `
        // Broad grazing scatter, tinted by the clay and the incident light.
        float rim = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        outgoingLight += rim * rim * 0.17 * sqrt(max(outgoingLight, vec3(0.0))) * vec3(1.0, 0.91, 0.8);
        #include <opaque_fragment>
      `)
  }
  return material
}
