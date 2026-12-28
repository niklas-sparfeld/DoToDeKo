import { Data3DTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping } from './vendor/three.module.min.js'
import { unit } from './voxels.js'

// A single seamless volume for all clay programs. Mipmaps filter the fine
// pores when a surface recedes or turns edge-on. Never use the game's RNG.
let grain
function clayGrain() {
  if (grain) return grain
  const side = 32
  const bytes = new Uint8Array(side ** 3)
  let seed = 173
  for (let i = 0; i < bytes.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    bytes[i] = seed >>> 24
  }
  grain = new Data3DTexture(bytes, side, side, side)
  grain.format = RedFormat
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

vec2 clayPress(vec3 point, float frequency, vec3 shift) {
  vec3 sampleAt = point * frequency + shift;
  vec3 seed = clayHash(floor(sampleAt) + 1.0);
  vec3 q = fract(sampleAt) - 0.5 - (seed - 0.5) * 0.16;
  vec3 axis = normalize(seed - 0.5 + vec3(0.001));
  float along = dot(q, axis);
  float distanceSq = dot(q, q) + 1.15 * along * along;
  float press = 1.0 - smoothstep(0.001, 0.17, distanceSq);
  // Off-centre loops bend across the pad. Fade by the projected spacing
  // of the ridges themselves, independent of the broad indentation.
  float arc = length(q + axis * 0.23) + 0.28 * along * along;
  float phase = arc * 158.0 + 1.3 * sin(18.0 * along);
  float ridge = sin(phase) * press * (1.0 - smoothstep(1.4, 3.8, fwidth(phase)));
  return vec2(press * (0.52 + 0.48 * seed.x), ridge * smoothstep(0.18, 0.68, seed.z));
}

// Pigment and height share the same folds. Bend fine striations with the
// broader patches so the marks follow each other around corners.
vec2 clayFinish(out float tint, out float relief) {
  vec3 p = vClaySurface;
  p.xz = mat2(0.8, 0.6, -0.6, 0.8) * p.xz;
  float width = length(fwidth(p));
  float visible = 1.0 - smoothstep(0.18, 0.73, width);
  float fold = texture(clayGrain, p * 0.036).r - 0.5;
  float grit = texture(clayGrain, p.zxy * 0.47).r - 0.5;
  float flecks = texture(clayGrain, p.yzx * 0.15).r - 0.5;
  tint = 0.245 * fold + 0.14 * flecks + 0.245 * grit;
  relief = 0.014 * fold + 0.003 * flecks + 0.0013 * grit;
  p += vec3(0.085, -0.05, 0.09) * fold + 0.018 * flecks;
  vec2 stamped = clayPress(p, 0.32, vec3(0.17, 0.43, 0.19));
#ifndef CLAY_SIMPLE
  vec3 pulled = p * vec3(0.028, 0.12, 0.19) + fold * vec3(0.0, 0.045, 0.082);
  float streak = texture(clayGrain, pulled).r - 0.5;
  float scratch = smoothstep(0.24, 0.46, -streak);
  float pit = smoothstep(0.26, 0.46, -grit);
  tint += 0.135 * streak - 0.060 * scratch - 0.09 * pit;
  relief += 0.003 * streak - 0.002 * scratch - 0.0016 * pit;
  float near = 1.0 - smoothstep(0.11, 0.25, width);
  stamped += near * 0.72 * clayPress(p, 0.49, vec3(1.7, 0.2, 0.43));
  stamped += near * 1.12 * clayPress(p, 0.26, vec3(0.15, 3.1, 0.73));
#endif
  return stamped * visible;
}
`

// Clone the existing programs so fog, vertex tint, ruin stipple, blending and
// shadow support keep their normal Three.js paths.
export function clayMaterial(base, { world, canopy, turf, simple, origin, mistColor }) {
  const material = base.clone()
  const lit = base.isMeshLambertMaterial
  material.defines = { ...material.defines }
  if (simple) material.defines.CLAY_SIMPLE = 1
  if (canopy) material.defines.CLAY_CANOPY = 1
  material.customProgramCacheKey = () => 'clay'
  material.onBeforeCompile = shader => {
    shader.uniforms.clayGrain = { value: clayGrain() }
    shader.uniforms.clayOrigin = origin
    shader.uniforms.clayTurf = { value: turf }
    shader.uniforms.clayWorld = { value: world }
    shader.uniforms.clayMist = { value: mistColor }
    shader.vertexShader = `
      varying vec3 vClaySurface;
      uniform float clayOrigin;
      uniform bool clayWorld;
      uniform bool clayTurf;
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
    // Blend the vertical faces of shallow ground relief toward the top.
    // Tall rock banks and cut surfaces have separate meshes.
    if (lit) shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `
      #include <beginnormal_vertex>
      if (clayTurf && normal.y == 0.0) objectNormal = normalize(normal + vec3(0.0, 1.8, 0.0));
    `)
    shader.fragmentShader = `
      ${surface}
      uniform vec3 clayMist;
      #ifdef CLAY_CANOPY
        varying vec3 vClayBend;
      #endif
      ${shader.fragmentShader}
    `
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        float clayTint, clayRelief;
        vec2 clayMark = clayFinish(clayTint, clayRelief);
        float clayLuma = dot(diffuseColor.rgb, vec3(0.28, 0.59, 0.13));
        float clayChroma = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b) -
          min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b);
        float clayMix = mix(0.24, 0.12, smoothstep(0.1, 0.55, clayChroma));
        vec3 clayPigment = mix(diffuseColor.rgb, vec3(clayLuma), clayMix);
        clayPigment = mix(clayPigment, vec3(0.98, 0.79, 0.59), 0.035);
        clayPigment *= max(vec3(0.35), 1.0 + clayTint * vec3(1.05, 0.94, 0.80)
          - 0.16 * clayMark.x + 0.052 * clayMark.y);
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
        float clayDepth = clayRelief - 0.068 * clayMark.x + 0.0016 * clayMark.y;
        vec3 clayDx = dFdx(-vViewPosition);
        vec3 clayDy = dFdy(-vViewPosition);
        vec3 clayRx = cross(clayDy, normal);
        vec3 clayRy = cross(normal, clayDx);
        float clayDet = dot(clayDx, clayRx);
        vec3 clayGrad = dFdx(clayDepth) * clayRx + dFdy(clayDepth) * clayRy;
        normal = normalize(normal - sign(clayDet) * clayGrad / max(abs(clayDet), 0.00000001));
        #ifdef CLAY_CANOPY
          normal = normalize(normal + mat3(viewMatrix) * vClayBend * 0.25);
        #endif
      `)
  }
  return material
}
