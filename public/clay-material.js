import { unit } from './voxels.js'

const surface = /* glsl */ `
varying vec3 vClaySurface;

vec3 clayHash(vec3 cell) {
  vec3 p = fract(cell * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

vec2 clayPress(vec3 point, float frequency, vec3 shift, float footprint) {
  vec3 sampleAt = point * frequency + shift;
  vec3 seed = clayHash(floor(sampleAt) + 1.0);
  vec3 q = fract(sampleAt) - 0.5 - (seed - 0.5) * 0.16;
  vec3 axis = normalize(seed + vec3(0.15, 0.31, 0.21));
  float along = dot(q, axis);
  float distanceSq = dot(q, q) + 1.8 * along * along;
  float press = 1.0 - smoothstep(0.005, 0.16, distanceSq);
  float ridge = 0.0;
#ifndef CLAY_SIMPLE
  if (footprint < 0.095 && seed.z > 0.29) {
    float arc = length(q + axis * 0.2);
    ridge = sin(arc * 95.0) * press * (1.0 - smoothstep(0.028, 0.095, footprint));
  }
#endif
  return vec2(press * (0.65 + 0.35 * seed.x), ridge);
}

vec2 clayFinish() {
  vec3 p = vClaySurface;
  float width = length(fwidth(p));
  float visible = 1.0 - smoothstep(0.18, 0.73, width);
  if (visible == 0.0) return vec2(0.0);
  vec2 stamped = clayPress(p, 0.32, vec3(0.17, 0.43, 0.19), width);
#ifndef CLAY_SIMPLE
  if (width < 0.25) {
    float near = 1.0 - smoothstep(0.11, 0.25, width);
    stamped += near * 0.38 * clayPress(p, 0.49, vec3(1.7, 0.2, 0.43), width);
    stamped += near * 0.23 * clayPress(p, 0.26, vec3(0.15, 3.1, 0.73), width);
    stamped.y += near * 0.09 * sin(dot(p, vec3(11.9, 14.3, 17.1)));
  }
#endif
  return stamped * visible;
}
`

// Clone the existing programs so fog, vertex tint, ruin stipple, blending and
// shadow support keep their normal Three.js paths.
export function clayMaterial(base, { world, canopy, simple, origin, mistColor }) {
  const material = base.clone()
  const lit = base.isMeshLambertMaterial
  material.defines = { ...material.defines }
  if (simple) material.defines.CLAY_SIMPLE = 1
  if (canopy) material.defines.CLAY_CANOPY = 1
  material.customProgramCacheKey = () => 'clay'
  material.onBeforeCompile = shader => {
    shader.uniforms.clayOrigin = origin
    shader.uniforms.clayWorld = { value: world }
    shader.uniforms.clayMist = { value: mistColor }
    shader.vertexShader = `
      varying vec3 vClaySurface;
      uniform float clayOrigin;
      uniform bool clayWorld;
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
      vClaySurface = clayPosition * ${(unit / 10).toFixed(1)};
      #ifdef CLAY_CANOPY
        float corner = max(0.0, clayCorner - 1.0);
        vec3 signVector = mod(floor(corner / vec3(1.0, 2.0, 4.0)), 2.0) * 2.0 - 1.0;
        vClayBend = step(0.5, clayCorner) * (signVector - normal * dot(normal, signVector));
      #endif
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
        vec2 clayMark = clayFinish();
        float clayLuma = dot(diffuseColor.rgb, vec3(0.28, 0.59, 0.13));
        float clayChroma = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b) -
          min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b);
        float clayMix = mix(0.16, 0.062, smoothstep(0.1, 0.55, clayChroma));
        vec3 clayPigment = mix(diffuseColor.rgb, vec3(clayLuma), clayMix);
        clayPigment *= vec3(1.035, 1.008, 0.968) * (1.0 - 0.19 * clayMark.x + 0.037 * clayMark.y);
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
        #ifndef CLAY_SIMPLE
        float clayDepth = -0.029 * clayMark.x + 0.0012 * clayMark.y;
        vec3 clayDx = dFdx(-vViewPosition);
        vec3 clayDy = dFdy(-vViewPosition);
        vec3 clayRx = cross(clayDy, normal);
        vec3 clayRy = cross(normal, clayDx);
        float clayDet = dot(clayDx, clayRx);
        vec3 clayGrad = dFdx(clayDepth) * clayRx + dFdy(clayDepth) * clayRy;
        normal = normalize(normal - sign(clayDet) * clayGrad / max(abs(clayDet), 0.00000001));
        #endif
        #ifdef CLAY_CANOPY
          normal = normalize(normal + mat3(viewMatrix) * vClayBend * 0.52);
        #endif
      `)
  }
  return material
}
